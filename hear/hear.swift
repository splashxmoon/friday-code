// friday-hear: Talk to Friday's ears on a Mac (src/hear-pick.ts, src/local/desktop-hear.ts). Apple's speech recognition, forced to
// run on this Mac (requiresOnDeviceRecognition), with the project's words as hints (contextualStrings) and live words as they are
// heard. Nothing is downloaded and no audio leaves the Mac: a language this Mac can't recognise on its own is refused ("on-device"),
// and Friday hears with its own Whisper model instead.
//
// In:  one JSON line first, {"language":"en-US","words":["friday-code","Ivy"]}; later "stop" (or the end of input) ends it.
// Out: JSON lines: {"type":"ready"}, {"type":"partial","text":…}, {"type":"level","value":0..1}, {"type":"final","text":…},
//      {"type":"error","code":"denied"|"mic-denied"|"language"|"on-device"|"mic"|"start"|"recognition","message":…}.
//
// Built by scripts/hear-bundle.mts with swiftc into build/hear/mac-<arch>/friday-hear, packed as Resources/hear.

import AVFoundation
import Foundation
import Speech

setvbuf(stdout, nil, _IOLBF, 0)

let out = FileHandle.standardOutput
let lock = NSLock()
func emit(_ o: [String: Any]) {
  guard let d = try? JSONSerialization.data(withJSONObject: o), var s = String(data: d, encoding: .utf8) else { return }
  s += "\n"
  lock.lock()
  out.write(s.data(using: .utf8)!)
  lock.unlock()
}
func fail(_ code: String, _ message: String) -> Never {
  emit(["type": "error", "code": code, "message": message])
  exit(2)
}

// The first line: what to listen for.
guard let first = readLine(strippingNewline: true), let cfgData = first.data(using: .utf8),
  let cfg = (try? JSONSerialization.jsonObject(with: cfgData)) as? [String: Any]
else { fail("start", "No settings line.") }
let language = (cfg["language"] as? String) ?? "en-US"
let words = ((cfg["words"] as? [String]) ?? []).prefix(100).map { String($0.prefix(60)) }

// Permission to recognise speech, then the microphone: each asked once by macOS, for Friday.
let auth = DispatchSemaphore(value: 0)
var speechOK = SFSpeechRecognizerAuthorizationStatus.notDetermined
SFSpeechRecognizer.requestAuthorization { s in
  speechOK = s
  auth.signal()
}
auth.wait()
if speechOK != .authorized { fail("denied", "Speech recognition isn't allowed for Friday.") }
let micWait = DispatchSemaphore(value: 0)
var micOK = false
AVCaptureDevice.requestAccess(for: .audio) { ok in
  micOK = ok
  micWait.signal()
}
micWait.wait()
if !micOK { fail("mic-denied", "The microphone isn't allowed for Friday.") }

guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: language)) else { fail("language", "No speech recognition for \(language).") }
if !recognizer.supportsOnDeviceRecognition { fail("on-device", "\(language) can't be recognised on this Mac.") }
if !recognizer.isAvailable { fail("language", "Speech recognition for \(language) isn't available now.") }

let engine = AVAudioEngine()
let input = engine.inputNode
let format = input.outputFormat(forBus: 0)
if format.channelCount == 0 || format.sampleRate == 0 { fail("mic", "No microphone.") }

// The words heard in earlier recognitions of this turn (Apple's runs about a minute each, so a long turn is several), and now.
var before = ""
var now = ""
var request: SFSpeechAudioBufferRecognitionRequest!
var task: SFSpeechRecognitionTask?
var stopping = false
let state = NSLock()
let done = DispatchSemaphore(value: 0)

func joined() -> String { [before, now].filter { !$0.isEmpty }.joined(separator: " ") }

func begin() {
  let r = SFSpeechAudioBufferRecognitionRequest()
  r.shouldReportPartialResults = true
  r.requiresOnDeviceRecognition = true
  r.contextualStrings = Array(words)
  r.taskHint = .dictation
  if #available(macOS 13, *) { r.addsPunctuation = true }
  state.lock()
  request = r
  state.unlock()
  task = recognizer.recognitionTask(with: r) { result, error in
    state.lock()
    defer { state.unlock() }
    if let result = result {
      now = result.bestTranscription.formattedString
      if result.isFinal {
        if stopping {
          emit(["type": "final", "text": joined()])
          done.signal()
          return
        }
        // Apple's minute is up mid-turn: what it heard is kept, and a new recognition carries on.
        before = joined()
        now = ""
        DispatchQueue.main.async { begin() }
        return
      }
      emit(["type": "partial", "text": joined()])
    } else if let error = error {
      if stopping {
        emit(["type": "final", "text": joined()])
        done.signal()
        return
      }
      let ns = error as NSError
      // "No speech detected" ends a quiet recognition: begin again, as nothing was lost.
      if ns.code == 1110 || ns.code == 203 {
        before = joined()
        now = ""
        DispatchQueue.main.async { begin() }
        return
      }
      emit(["type": "error", "code": "recognition", "message": error.localizedDescription])
      DispatchQueue.main.async { exit(3) }
    }
  }
}

// How loud, ten times a second, for the level meter and the pause that ends a turn.
var lastLevel = Date.distantPast
input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
  state.lock()
  let r = request
  state.unlock()
  r?.append(buffer)
  guard let ch = buffer.floatChannelData?[0] else { return }
  let n = Int(buffer.frameLength)
  if n == 0 || Date().timeIntervalSince(lastLevel) < 0.1 { return }
  lastLevel = Date()
  var sum: Float = 0
  for i in 0..<n { sum += ch[i] * ch[i] }
  let rms = sqrt(sum / Float(n))
  emit(["type": "level", "value": Double(min(1, rms * 4))])
}

engine.prepare()
do {
  try engine.start()
} catch {
  fail("mic", "The microphone didn't start: \(error.localizedDescription)")
}
begin()
emit(["type": "ready"])

// "stop", or the end of input (Friday went away): the last words, then out.
DispatchQueue.global().async {
  while let line = readLine(strippingNewline: true) {
    if line.trimmingCharacters(in: .whitespaces) == "stop" { break }
  }
  state.lock()
  stopping = true
  let r = request
  state.unlock()
  engine.stop()
  input.removeTap(onBus: 0)
  r?.endAudio()
  // Apple's last result can take a moment; the words so far are the answer if it doesn't come.
  if done.wait(timeout: .now() + 2) == .timedOut {
    state.lock()
    emit(["type": "final", "text": joined()])
    state.unlock()
  }
  exit(0)
}

RunLoop.main.run()
