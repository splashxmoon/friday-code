# hear.ps1: Talk to Friday's ears on Windows (src/hear-pick.ts, src/local/desktop-hear.ts). Windows' own offline speech recognition
# (System.Speech, a DictationGrammar), run with the built-in Windows PowerShell: nothing to compile, nothing downloaded, no audio sent.
# The project's words are a small grammar beside dictation, so they are heard as written.
#
# In:  one JSON line first, {"language":"en-US","words":["friday-code","Ivy"]}; later "stop" (or the end of input) ends it.
# Out: JSON lines, the same as the Mac's helper: {"type":"ready"}, {"type":"partial","text":...}, {"type":"level","value":0..1},
#      {"type":"final","text":...}, {"type":"error","code":"no-engine"|"mic"|"start","message":...}.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)

function Emit($o) {
  [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
}
function Fail($code, $message) {
  Emit @{ type = 'error'; code = $code; message = $message }
  exit 2
}

try {
  $cfg = [Console]::In.ReadLine() | ConvertFrom-Json
} catch {
  Fail 'start' 'No settings line.'
}
if ($null -eq $cfg) { Fail 'start' 'No settings line.' }
$language = if ($cfg.language) { [string]$cfg.language } else { 'en-US' }

try {
  Add-Type -AssemblyName System.Speech
} catch {
  Fail 'no-engine' 'System.Speech is not on this computer.'
}

$engine = $null
try {
  $culture = New-Object System.Globalization.CultureInfo($language)
  $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($culture)
} catch {
  # No recogniser for this language: the language's family ("en" for "en-GB"), else none.
  try {
    $info = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() | Where-Object { $_.Culture.TwoLetterISOLanguageName -eq $language.Substring(0, 2) } | Select-Object -First 1
    if ($null -eq $info) { Fail 'no-engine' "Windows has no speech engine for $language." }
    $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($info)
  } catch {
    Fail 'no-engine' "Windows has no speech engine for $language."
  }
}

$engine.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
$words = @($cfg.words | Where-Object { $_ -and $_.Length -le 60 } | Select-Object -First 100)
if ($words.Count -gt 0) {
  try {
    $choices = New-Object System.Speech.Recognition.Choices
    $choices.Add([string[]]$words)
    $builder = New-Object System.Speech.Recognition.GrammarBuilder($choices)
    $builder.Culture = $engine.RecognizerInfo.Culture
    $engine.LoadGrammar((New-Object System.Speech.Recognition.Grammar($builder)))
  } catch {
    # A word the grammar can't take: dictation alone.
  }
}
try {
  $engine.SetInputToDefaultAudioDevice()
} catch {
  Fail 'mic' 'No microphone found.'
}

Register-ObjectEvent -InputObject $engine -EventName SpeechHypothesized -SourceIdentifier hyp | Out-Null
Register-ObjectEvent -InputObject $engine -EventName SpeechRecognized -SourceIdentifier rec | Out-Null
Register-ObjectEvent -InputObject $engine -EventName AudioLevelUpdated -SourceIdentifier lvl | Out-Null

$engine.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
Emit @{ type = 'ready' }

# What is settled (each phrase Windows recognised), and the phrase still being heard.
$settled = ''
$lastLevel = [DateTime]::MinValue
function Joined($live) { (($settled, $live) | Where-Object { $_ }) -join ' ' }
function Drain() {
  foreach ($ev in @(Get-Event -ErrorAction SilentlyContinue)) {
    switch ($ev.SourceIdentifier) {
      'hyp' { Emit @{ type = 'partial'; text = (Joined $ev.SourceEventArgs.Result.Text) } }
      'rec' {
        $t = $ev.SourceEventArgs.Result.Text
        if ($t) { $script:settled = Joined $t }
        Emit @{ type = 'partial'; text = $script:settled }
      }
      'lvl' {
        $now = [DateTime]::UtcNow
        if (($now - $script:lastLevel).TotalMilliseconds -ge 100) {
          $script:lastLevel = $now
          Emit @{ type = 'level'; value = [Math]::Min(1, $ev.SourceEventArgs.AudioLevel / 100.0) }
        }
      }
    }
    Remove-Event -EventIdentifier $ev.EventIdentifier
  }
}

$line = [Console]::In.ReadLineAsync()
while ($true) {
  Drain
  if ($line.IsCompleted) {
    $got = $line.Result
    if ($null -eq $got -or $got.Trim() -eq 'stop') { break }
    $line = [Console]::In.ReadLineAsync()
  }
  Start-Sleep -Milliseconds 40
}

# The phrase under way is finished, then the last words go out.
$engine.RecognizeAsyncStop()
$until = [DateTime]::UtcNow.AddMilliseconds(1500)
while ([DateTime]::UtcNow -lt $until) {
  Drain
  Start-Sleep -Milliseconds 50
}
Emit @{ type = 'final'; text = $settled }
$engine.Dispose()
exit 0
