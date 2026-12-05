# 재현 방법

외부 패키지 없이 Node.js와 FFmpeg 6.1.x를 사용한다. 재현 스크립트의 인수는 원본 PCM WAV, 분석 폴더, 임시 필터본 경로다.

1. ZIP의 reproduce/scripts 안 파일을 작업 폴더의 scripts/에 복사한다.
2. 사용자의 원본 WAV를 attached_assets/WAAV0002_1796498852567.WAV 위치에 둔다. 아래 필터본 경로는 없던 임시 파일이어야 한다. 원본을 출력 경로로 지정하지 않는다.
3. 작업 폴더에서 다음 명령을 실행한다.

```sh
node scripts/analyze-browser-metronome-wav.cjs
ffmpeg -hide_banner -loglevel error -i attached_assets/WAAV0002_1796498852567.WAV -af 'highpass=f=300:poles=2,lowpass=f=8000:poles=2' -c:a pcm_s16le /tmp/browser-metronome-bandpass.wav
node scripts/analyze-browser-metronome-wav.cjs /tmp/browser-metronome-bandpass.wav generated-artifacts/browser-metronome-analysis/filtered
node scripts/summarize-browser-metronome-analysis.cjs
node scripts/verify-browser-metronome-analysis.cjs
node scripts/write-browser-metronome-report.cjs
```

생성된 데이터는 generated-artifacts/browser-metronome-analysis/에 남는다. 첫·마지막 클릭 범위를 임의로 시간 자르지 않고 강한 피크에서 검출하며, 1초 격자에 스냅하지 않는다. 보조 도구는 명시된 48kHz/16비트/2채널 입력을 대상으로 한다. 전체 포락선 두 개는 약 82MB, 임시 PCM 필터본은 약 338MB다. ZIP에는 이 큰 파일과 원본을 제외했다. 검증용 합성 파일과 노이즈 수치는 분석용이며 사용자 녹음을 바꾸지 않는다.

원본 SHA-256: 43dae5f7711f7a5d8e6d6aed49b70cc30bbc497cea8748f7f961009a13ec9cdf
