import AppKit
@preconcurrency import ScreenCaptureKit
import AVFoundation
// TestRec: records one display (+ system audio) with ScreenCaptureKit.
// args: <out.mov> <stopfile> <log> [displayID]   (no displayID = display with the most pixels)
let a = CommandLine.arguments
let out = URL(fileURLWithPath: a[1]), stopFile = a[2], logURL = URL(fileURLWithPath: a[3])
func w(_ s: String) { let old = (try? String(contentsOf: logURL, encoding: .utf8)) ?? ""; try? (old + s + "\n").write(to: logURL, atomically: true, encoding: .utf8) }
NSApplication.shared.setActivationPolicy(.accessory)
class R: NSObject, SCRecordingOutputDelegate, SCStreamDelegate {
  var stream: SCStream?
  func recordingOutputDidStartRecording(_ r: SCRecordingOutput) { w("started") }
  func recordingOutputDidFinishRecording(_ r: SCRecordingOutput) { w("finished"); NSApp.terminate(nil) }
  func recordingOutput(_ r: SCRecordingOutput, didFailWithError e: Error) { w("fail \(e)"); NSApp.terminate(nil) }
  func stream(_ s: SCStream, didStopWithError e: Error) { w("stream stop \(e)") }
}
let r = R()
Task {
  do {
    let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
    // pick the requested display, else the one with the most native pixels
    func px(_ d: SCDisplay) -> Int { CGDisplayCopyDisplayMode(d.displayID)?.pixelWidth ?? d.width }
    let wanted = a.count > 4 ? UInt32(a[4]) : nil
    let pick = wanted.flatMap { id in content.displays.first { $0.displayID == id } } ?? content.displays.max(by: { px($0) < px($1) })
    guard let display = pick else { w("no display"); exit(1) }
    let pw = px(display), ph = CGDisplayCopyDisplayMode(display.displayID)?.pixelHeight ?? display.height
    let filter = SCContentFilter(display: display, excludingWindows: [])
    let cfg = SCStreamConfiguration()
    cfg.width = pw; cfg.height = ph
    cfg.minimumFrameInterval = CMTime(value: 1, timescale: 30)
    cfg.capturesAudio = true; cfg.sampleRate = 48000; cfg.channelCount = 2
    cfg.showsCursor = true
    let stream = SCStream(filter: filter, configuration: cfg, delegate: r); r.stream = stream
    let oc = SCRecordingOutputConfiguration(); oc.outputURL = out; oc.outputFileType = .mov; oc.videoCodecType = .h264
    let ro = SCRecordingOutput(configuration: oc, delegate: r)
    try stream.addRecordingOutput(ro)
    try await stream.startCapture()
    w("capturing \(display.width)x\(display.height) px=\(pw)x\(ph) id=\(display.displayID) t0=\(Int(Date().timeIntervalSince1970 * 1000))")
    DispatchQueue.main.async {
      Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { t in
        if FileManager.default.fileExists(atPath: stopFile) { t.invalidate(); w("stopping"); Task { try? await stream.stopCapture(); w("stopped"); DispatchQueue.main.asyncAfter(deadline: .now()+10) { w("exit fallback"); NSApp.terminate(nil) } } }
      }
    }
  } catch { w("error \(error)"); exit(1) }
}
NSApp.run()
