param(
  [string]$ScriptFile,
  [string]$OutWav,
  [string]$OutJson,
  [string]$Voice = "Microsoft David Desktop",
  [int]$Rate = 1,
  [int]$PauseMs = 450
)
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.SelectVoice($Voice)
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$synth.SetOutputToWaveFile($OutWav, $fmt)

$lines = Get-Content -LiteralPath $ScriptFile | Where-Object { $_.Trim() -ne "" }
$rateWord = if ($Rate -ge 2) { "fast" } elseif ($Rate -le -2) { "slow" } else { "medium" }
$body = ($lines | ForEach-Object { [System.Security.SecurityElement]::Escape($_) + " <break time=`"$($PauseMs)ms`"/>" }) -join "`n"
$ssml = "<speak version=`"1.0`" xmlns=`"http://www.w3.org/2001/10/synthesis`" xml:lang=`"en-US`"><prosody rate=`"$rateWord`">$body</prosody></speak>"

$script:words = New-Object System.Collections.ArrayList
$synth.add_SpeakProgress({
  param($sender, $e)
  [void]$script:words.Add([pscustomobject]@{ text = $e.Text; start = [math]::Round($e.AudioPosition.TotalSeconds * 16000 / 48000, 3); char = $e.CharacterPosition })
})
$synth.Rate = $Rate
$synth.SpeakSsml($ssml)
$synth.SetOutputToNull()
$synth.Dispose()
$script:words | ConvertTo-Json | Set-Content -LiteralPath $OutJson -Encoding utf8
"words: $($script:words.Count)"
