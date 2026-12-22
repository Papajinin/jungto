// 강의 음성 만들기: 맥에 있는 Siri 음성 1(남자, Jinsoo)로 원문·설명을 읽어 data/audio/에 저장
// 쓰는 법: swift tools/audio/make.swift 1 13          → 그 강의의 원문·설명
//          swift tools/audio/make.swift --text 1      → 읽을 글만 보기 (소리는 안 만듦)
// 화면의 글과 읽을 글이 모두 그대로면 건너뜀 (바뀐 탭만 통째로 다시 만듦, 읽는 시간의 1/8쯤 걸림). 올리기는 node tools/push/push-audio.mjs
// 목소리가 없다고 나오면: 시스템 설정 → 손쉬운 사용 → 말하기 → 시스템 음성에서 한국어 Siri 음성 1을 고름
import AppKit
import AVFoundation
import WebKit

let VOICE = "com.apple.siri.natural.Jinsoo"
var args = Array(CommandLine.arguments.dropFirst())
let textOnly = args.contains("--text"); args.removeAll { $0 == "--text" }
let fm = FileManager.default
let read = { (p: String) in try! String(contentsOfFile: p, encoding: .utf8) }
guard fm.fileExists(atPath: "tts-text.js") else { print("jungto 폴더에서 실행해 주세요"); exit(1) }
try? fm.createDirectory(atPath: "data/audio", withIntermediateDirectories: true)
let voice = AVSpeechSynthesisVoice(identifier: VOICE)
if voice == nil && !textOnly { print("Siri 음성 1이 맥에 없어요. 다른 목소리로 만들지 않고 멈춰요."); exit(1) }

final class Maker: NSObject, WKNavigationDelegate {
  let web = WKWebView(frame: .init(x: 0, y: 0, width: 400, height: 400))
  let synth = AVSpeechSynthesizer()
  func start() { web.navigationDelegate = self; web.loadHTMLString("<body></body>", baseURL: nil) }
  func webView(_ w: WKWebView, didFinish n: WKNavigation!) {
    Task { @MainActor in
      do { try await run(); exit(0) } catch { print("오류:", error); exit(1) }
    }
  }
  @MainActor func run() async throws {
    let js = read("tts-text.js") + "\n" + read("tools/audio/speech.js")
    for a in args {
      let id = String(format: "%02d", Int(a)!)
      for mode in ["orig", "exp"] {
        let json = read("data/out/\(id).json")
        let r = try await web.callAsyncJavaScript(js + "\nreturn JSON.stringify(speechOf(JSON.parse(src), mode));",
          arguments: ["src": json, "mode": mode], contentWorld: .page) as! String
        let o = try JSONSerialization.jsonObject(with: Data(r.utf8)) as! [String: Any]
        let hash = o["hash"] as! String, say = o["say"] as! String, blocks = o["blocks"] as! [[Any]], left = o["left"] as! String
        if !left.isEmpty { print("  확인할 것: \(id) \(mode) 문단에 안 들어간 글:", left.prefix(80)) }
        if textOnly { print("## \(id) \(mode)"); blocks.forEach { print("\($0[0])\t\(($0[1] as! String).replacingOccurrences(of: "\n", with: " // "))") }; continue }
        let base = "data/audio/\(id)-\(mode)"
        if let d = fm.contents(atPath: base + ".json"), fm.fileExists(atPath: base + ".m4a"),
           let old = try? JSONSerialization.jsonObject(with: d) as? [String: Any], old["hash"] as? String == hash, old["say"] as? String == say { print("그대로: \(id) \(mode)"); continue }
        try await make(base, hash, say, blocks)
      }
    }
  }
  func speak(_ t: String) async -> [AVAudioPCMBuffer] {
    let u = AVSpeechUtterance(string: t); u.voice = voice
    return await withCheckedContinuation { c in
      var out: [AVAudioPCMBuffer] = [], done = false
      synth.write(u) { b in
        guard !done, let p = b as? AVAudioPCMBuffer else { return }
        if p.frameLength == 0 { done = true; c.resume(returning: out); return }
        out.append(p)
      }
    }
  }
  @MainActor func make(_ base: String, _ hash: String, _ say: String, _ blocks: [[Any]]) async throws {
    let t0 = Date(), tmp = base + ".caf"
    try? fm.removeItem(atPath: tmp)
    var f: AVAudioFile?, frames = 0.0, rate = 48000.0, marks: [[Double]] = []
    func silence(_ sec: Double, _ fmt: AVAudioFormat) throws {
      let n = AVAudioFrameCount(sec * fmt.sampleRate), z = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: n)!
      z.frameLength = n; memset(z.floatChannelData![0], 0, Int(n) * 4)
      try f!.write(from: z); frames += Double(n)
    }
    for (k, b) in blocks.enumerated() {
      let head = (b[2] as! NSNumber).boolValue, parts = (b[1] as! String).components(separatedBy: "\n")
      var bufs: [AVAudioPCMBuffer] = []
      for (j, t) in parts.enumerated() {
        var got = await speak(t)
        let sec = { (x: [AVAudioPCMBuffer]) in x.reduce(0.0) { $0 + Double($1.frameLength) / $1.format.sampleRate } }
        // 글 길이에 견줘 너무 짧으면 잘린 것 (보통 1초에 7~8자)
        if t.count > 25 && Double(t.count) / max(sec(got), 0.1) > 10.5 {
          got = await speak(t)
          if Double(t.count) / max(sec(got), 0.1) > 10.5 { print("  확인할 것: 잘렸을 수 있음 \(base) 문단 \(b[0]) \(String(format: "%.1f", sec(got)))초 \(t.count)자:", t.prefix(50)) }
        }
        bufs += got
        if j < parts.count - 1, let fm = got.first?.format {          // 나눈 곳은 문장 사이만큼만 쉼
          let z = AVAudioPCMBuffer(pcmFormat: fm, frameCapacity: AVAudioFrameCount(0.2 * fm.sampleRate))!
          z.frameLength = z.frameCapacity; memset(z.floatChannelData![0], 0, Int(z.frameLength) * 4); bufs.append(z)
        }
      }
      guard let fmt = bufs.first?.format else { throw NSError(domain: "소리가 안 만들어짐: \(b[1])", code: 1) }
      if f == nil {
        rate = fmt.sampleRate
        f = try AVAudioFile(forWriting: URL(fileURLWithPath: tmp), settings: fmt.settings, commonFormat: fmt.commonFormat, interleaved: fmt.isInterleaved)
      } else if head { try silence(0.5, fmt) }         // 제목 앞에서 조금 더 쉼
      marks.append([(b[0] as! NSNumber).doubleValue, (frames / rate * 100).rounded() / 100])
      for p in bufs { try f!.write(from: p); frames += Double(p.frameLength) }
      try silence(k == blocks.count - 1 ? 0.8 : head ? 0.55 : 0.4, fmt)
    }
    f = nil
    let p = Process(); p.executableURL = URL(fileURLWithPath: "/usr/bin/afconvert")
    p.arguments = ["-f", "m4af", "-d", "aac", "-c", "1", "-b", "32000", tmp, base + ".m4a"]
    try p.run(); p.waitUntilExit()
    guard p.terminationStatus == 0 else { throw NSError(domain: "m4a로 줄이지 못함", code: 2) }
    try? fm.removeItem(atPath: tmp)
    let meta: [String: Any] = ["hash": hash, "say": say, "dur": (frames / rate).rounded(), "marks": marks]
    try JSONSerialization.data(withJSONObject: meta).write(to: URL(fileURLWithPath: base + ".json"))
    let size = (try fm.attributesOfItem(atPath: base + ".m4a")[.size] as! NSNumber).doubleValue / 1e6
    print(String(format: "만듦: %@  %.1f분  %.1fMB  (문단 %d, 걸린 시간 %.0f초)", base, frames / rate / 60, size, blocks.count, Date().timeIntervalSince(t0)))
  }
}
setvbuf(stdout, nil, _IOLBF, 0)
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let m = Maker(); m.start(); app.run()
