#!/usr/bin/env node
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const root = process.argv[2] || "generated-artifacts/browser-metronome-analysis";
const source = process.argv[3] || "attached_assets/WAAV0002_1796498852567.WAV";
const signal = JSON.parse(fs.readFileSync(path.join(root, "signal-summary.json"), "utf8"));
const filtered = JSON.parse(fs.readFileSync(path.join(root, "filtered/signal-summary.json"), "utf8"));
const timing = JSON.parse(fs.readFileSync(path.join(root, "timing-summary.json"), "utf8"));
const validation = JSON.parse(fs.readFileSync(path.join(root, "method-validation.json"), "utf8"));
const m = timing.mainTrain, steady = m.stationaryTrainAfterFirstInterval, extra = timing.extraTransients[0];
const f = (n, digits = 3) => Number(n).toFixed(digits);
const table = [
  ["클릭 수", m.count, steady.count],
  ["간격 수", m.intervals.count, steady.intervals.count],
  ["평균 간격 (ms)", f(m.intervals.meanMs, 6), f(steady.intervals.meanMs, 6)],
  ["중앙값 (ms)", f(m.intervals.medianMs, 3), f(steady.intervals.medianMs, 3)],
  ["표준편차 (ms)", f(m.intervals.standardDeviationMs, 6), f(steady.intervals.standardDeviationMs, 6)],
  ["최소 간격 (ms)", f(m.intervals.minimumMs, 3), f(steady.intervals.minimumMs, 3)],
  ["최대 간격 (ms)", f(m.intervals.maximumMs, 3), f(steady.intervals.maximumMs, 3)],
  ["1,000ms 대비 절대 편차 95백분위 (ms)", f(m.intervals.absDeviationFrom1000MsP95Ms, 3), f(steady.intervals.absDeviationFrom1000MsP95Ms, 3)],
  ["1,000ms 대비 절대 편차 99백분위 (ms)", f(m.intervals.absDeviationFrom1000MsP99Ms, 3), f(steady.intervals.absDeviationFrom1000MsP99Ms, 3)],
].map(row => `| ${row.join(" | ")} |`).join("\n");
const sensitivity = timing.thresholdSensitivity.map((row, i) => `| ${row.threshold} | ${timing.rawThresholdSensitivity[i].candidateCount} | ${row.candidateCount} |`).join("\n");
const variants = Object.entries(timing.variantSensitivity).map(([key, v]) => `| ${key} | ${f(v.intervals.standardDeviationMs, 4)} | ${f(v.intervals.minimumMs, 3)} | ${f(v.intervals.maximumMs, 3)} | ${f(v.absoluteIntervalDifferenceP99Ms, 3)} |`).join("\n");
const spectrumRows = validation.spectra.filter(x => ["regular-click", "extra-transient", "background"].includes(x.label)).map(x => {
  const below1k = x.bands.filter(b => b.highHz <= 1000).reduce((s, b) => s + b.fraction, 0) * 100;
  const mainBand = x.bands.filter(b => b.lowHz >= 1000 && b.highHz <= 6000).reduce((s, b) => s + b.fraction, 0) * 100;
  return `| ${x.label} | ${x.channel} | ${f(below1k, 2)}% | ${f(mainBand, 2)}% |`;
}).join("\n");
const ffmpeg = execFileSync("ffmpeg", ["-version"], { encoding: "utf8" }).split("\n")[0];
const versions = { node: process.version, ffmpeg };
const sourceHash = crypto.createHash("sha256");
const fd = fs.openSync(source, "r"), buffer = Buffer.alloc(4 * 1024 * 1024);
for (let n; (n = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0;) sourceHash.update(buffer.subarray(0, n));
fs.closeSync(fd);
const sha256 = sourceHash.digest("hex");
fs.writeFileSync(path.join(root, "source-integrity.json"), JSON.stringify({ source, sha256, sourceSize: signal.sourceBytes, versions }, null, 2) + "\n");
const report = `# 60 BPM 브라우저 메트로놈 녹음 타이밍 분석

## 핵심 결론

- 원본 WAV 전체는 **29분 18.260초**이다. 평균 BPM만 계산하지 않고 개별 클릭 시작점을 검출했다.
- 뚜렷한 주 클릭은 **${m.count.toLocaleString("en-US")}개**이며, **${m.first} ~ ${m.last}**에 이어진다.
- 첫 두 클릭 간격은 **989.125ms**로, 1초보다 **10.875ms 짧다**. 시작 직후 한 번의 짧은 간격이며 원본·필터본에서 함께 확인된다.
- 그 뒤 ${steady.intervals.count.toLocaleString("en-US")}개 간격의 평균은 **${f(steady.intervals.meanMs, 6)}ms**, 중앙값은 **1,000ms**이다. 이 검출법에서 대부분의 편차는 **0.125ms 이내**였다.
- 정상 연속 구간에서 누락이나 재생 정지를 나타내는 긴 간격은 발견하지 못했다. 다만 **${extra.sourceTimestamp}에 추가 충격음 후보 1개**가 있다. 평소 클릭과 파형·주파수·좌우 분포가 달라 주변 소음 가능성이 높지만, 녹음만으로 원인이나 중복음을 확정하지 않는다.
- 정상 구간을 60 BPM 격자와 비교하면 약 **29분 05.011초 동안 +${f(steady.cumulativeOffsetVersus60Ms, 3)}ms**의 누적 차이가 있다. 이는 약 **${f((steady.fitIntervalMs / 1000 - 1) * 1e6, 3)}ppm**의 미세한 클록 비율 차이에 해당하며, 녹음 장치와 재생 장치 중 어느 쪽 때문인지 구분할 수 없다.

**주의:** 아래 0.028ms 수준의 표준편차는 검출된 시각 배열의 통계다. 검출 간격 자체가 0.125ms이고 RMS 창은 0.5ms이므로, 실제 스피커 출력 지터를 0.028ms 정확도로 측정했다는 뜻이 아니다. 원본의 잡음이 많은 구간은 약 0.25~1.75ms의 검출 차이가 있었다.

## 1. 원본과 분석 구간

| 항목 | 값 |
|---|---|
| 원본 | ${path.basename(source)} |
| 전체 파일 크기 | ${signal.sourceBytes.toLocaleString("en-US")}바이트 |
| PCM 데이터 시작 위치 | ${signal.dataOffset}바이트 |
| PCM 데이터 크기 | ${signal.dataBytes.toLocaleString("en-US")}바이트 |
| 형식 | 48,000Hz · 16비트 정수 PCM · 스테레오 |
| 채널별 샘플 수 | ${signal.frames.toLocaleString("en-US")} |
| 전체 길이 | ${f(signal.durationSeconds, 3)}초 = 29:18.260 |
| 첫 주 클릭 | ${m.firstSeconds.toFixed(6)}초 |
| 마지막 주 클릭 | ${m.lastSeconds.toFixed(6)}초 |
| 첫~마지막 주 클릭 사이 | ${f(m.lastSeconds - m.firstSeconds, 6)}초 = 29:06.000 |
| 첫 클릭 이전 | ${f(m.firstSeconds, 3)}초, 연속 재생 통계 제외 |
| 마지막 클릭 시작~파일 끝 | ${f(signal.durationSeconds - m.lastSeconds, 3)}초, 마지막 클릭 꼬리와 종료 부근 소음 포함 |
| 클리핑 샘플 | 왼쪽 ${signal.global.clippedSamples[0]}, 오른쪽 ${signal.global.clippedSamples[1]} |

시작·끝의 제외 구간에는 조작음/환경음으로 보이는 충격 신호도 있으며, 완전한 무음이라고 부르지 않았다. 재생 버튼을 누르거나 정지한 시각이 없으므로 이 구간을 누락된 박으로 세지 않았다. 파일은 정확히 30분이 아니다.

## 2. 잡음 확인과 필터링

원본은 읽기 전용으로 사용했고 덮어쓰기·리샘플링·외부 업로드를 하지 않았다. 대표 클릭, 클릭 사이 배경, 추가 충격음을 좌우 채널별로 비교했다. 8,192샘플 Hann 창 FFT에서 배경은 1kHz 아래에 몰려 있고, 평소 클릭은 1~6kHz 비중이 높았다.

| 구간 | 채널 | 1kHz 미만 에너지 비중 | 1~6kHz 비중 |
|---|---|---:|---:|
${spectrumRows}

따라서 **300Hz 2극 고역통과 + 8,000Hz 2극 저역통과**의 최소 대역 처리를 분석용 복사본에 연속 적용했다. Q=0.707, causal IIR이며 **노이즈 게이트는 사용하지 않았다**. 필터 상태를 청크마다 초기화하지 않았으며 원본과 같은 샘플 수와 시간축을 유지했다.

- 원본 5ms 스테레오 RMS 중앙값: ${signal.global.rmsQuantiles["0.5"].toPrecision(6)}.
- 필터본 RMS 중앙값: ${filtered.global.rmsQuantiles["0.5"].toPrecision(6)}.
- 이 배경 지표는 약 ${f(20 * Math.log10(filtered.global.rmsQuantiles["0.5"] / signal.global.rmsQuantiles["0.5"]), 2)}dB 감소했다. 전체 프레임의 중앙값이므로 정밀한 독립 소음 측정과 동일하지는 않다.

### 위상·군지연·링잉 검증

- 합성 임펄스 시험에서 필터 출력이 입력보다 먼저 나오지 않았다. 출력 피크는 입력 피크보다 **${validation.filter.impulsePeakDelaySamples}샘플 = ${f(validation.filter.impulsePeakDelayMs, 6)}ms** 뒤였다.
- 이 피크 차이는 모든 주파수에 같은 지연이 생긴다는 뜻이 아니다. 주파수별 군지연은 다음과 같았다.
${validation.filter.groupDelay.map(x => `  - ${x.frequencyHz}Hz: ${f(x.groupDelayMs, 6)}ms`).join("\n")}
- 20ms 이후 임펄스 꼬리는 16비트로 저장한 시험에서 0으로 양자화됐다. 무한 정밀도에서 꼬리가 전혀 없다는 주장은 아니다.
- 필터본 시작점과 원본 시작점의 차이는 중앙값 ${f(m.filterVersusRawOnsetOffsetMs.median, 3)}ms, 5~95백분위 ${f(m.filterVersusRawOnsetOffsetMs.p05, 3)}~${f(m.filterVersusRawOnsetOffsetMs.p95, 3)}ms였다. 음량 기준·잡음 바닥의 변화 때문에 causal 필터라도 상대 임계값 시작점은 약간 빨라 보일 수 있다.
- 이 값을 임의로 보정해 실제 소리의 절대 시작점이라고 단정하지 않았다. 시각은 원본 파일과 같은 시간축의 검출 기준 시각이며, 원본·채널·임계값 대조를 함께 제공한다.

## 3. 클릭 검출 방법

1. 원본과 필터본을 작은 읽기 청크로 순회해 좌우 RMS·피크·1샘플 차분 RMS를 5ms마다 계산했다. 스테레오는 두 채널의 제곱 에너지를 평균해 위상 상쇄를 피했다.
2. 필터본 차분 RMS 피크에서 우선 주 클릭 후보를 찾았다. 주 피크 임계값은 0.005, 같은 충격의 잔향을 묶는 구간은 400ms다.
3. **별도로 40ms 분리 검출을 다시 수행**해 가까운 추가음이 위 묶음에서 사라지지 않게 했다. 그 결과 주 클릭 ${m.count}개 외에 위 추가 충격음 1개가 나왔다.
4. 각 후보 주위를 원본 샘플로 다시 읽고, 0.5ms RMS 창을 0.125ms씩 옮겨 시작점을 정밀화했다. 강한 본체의 20%/잡음 6배 공격 구간에서 뒤로 찾고, 바로 앞 1ms 안의 5%/잡음 6배 교차점을 사용했다. 앞선 작은 잡음에 잘못 붙는 검출은 제외했다.
5. 60 BPM 격자는 **측정 후 비교용**으로만 사용했다. 검출 시각을 1초 격자에 강제로 맞추지 않았다. 앱의 기존 BPM 추정 함수는 개별 시작점을 위한 충분한 시간 해상도가 아니므로 그 결과로 안정성을 대신 판단하지 않았다.

### 필터 전후 임계값 민감도

아래 개수는 주 피크 묶음 검출의 전체 파일 후보 수다. 40ms 추가음 검출과는 분리한다.

| 차분 RMS 임계값 | 원본 후보 | 필터본 후보 |
|---:|---:|---:|
${sensitivity}

0.005~0.02의 필터본에서 주 클릭 ${m.count}개가 유지됐다. 0.003으로 낮출 때 생기는 추가 후보는 시작·끝 부근을 포함한 잡음 후보다. 0.03은 너무 높아 약한 클릭 다수를 잃으므로 채택하지 않았다. 낮은 음량 클릭을 게이트로 잘라내지 않았으며, 40ms 재검사에서 나온 추가음은 버리지 않고 별도 의심 항목으로 남겼다.

## 4. 간격 통계

첫 간격을 숨기지 않고 전체 통계와 분리한 정상 연속 구간을 함께 제시한다. 표준편차는 모집단 방식(N으로 나눔), 백분위는 정렬 후 floor((N-1)×p) 위치의 값이다. 모두 샘플에서 검출한 시각을 사용한다.

| 지표 | 첫 간격 포함 | 첫 간격 이후 정상 구간 |
|---|---:|---:|
${table}

전체 구간 평균이 정확히 1초처럼 보이는 이유는 **첫 간격의 -10.875ms**와 이후 미세한 누적 +10.875ms가 우연히 상쇄되기 때문이다. 평균 BPM만으로 시작 현상을 놓치지 않아야 한다.

정상 구간에서 관찰된 최소·최대 999.875~1000.125ms는 검출 기준의 수치이지, 실제 모든 출력 간격의 오차가 반드시 0.125ms 이하임을 보장하지 않는다. 특히 잡음이 있는 원본 구간에서는 아래 교차 검출 차이를 고려해야 한다.

## 5. 누적 편차와 잔여 흔들림

- 첫 클릭을 기준으로 고정 60 BPM 격자를 놓으면 최대 절대 편차는 ${f(m.maximumFixed60CumulativeOffsetMs, 3)}ms이고, 마지막 편차는 ${f(m.lastFixed60CumulativeOffsetMs, 3)}ms다. 초기 짧은 간격과 후반의 미세한 속도 차이가 상쇄되어 마지막만 보면 문제를 놓칠 수 있다.
- 첫 간격 이후를 별도로 놓으면 60 BPM 대비 마지막 누적 편차는 **+${f(steady.cumulativeOffsetVersus60Ms, 3)}ms / ${f(steady.durationSeconds, 6)}초**다.
- 정상 구간의 선형 적합 간격은 **${f(steady.fitIntervalMs, 9)}ms**, 실효 BPM은 **${f(steady.effectiveBpm, 9)}**다.
- 이 평균 템포 성분을 제거한 **위상 잔차 RMS는 ${f(steady.detrendedPhaseResidualRmsMs, 6)}ms**, 범위는 ${f(steady.detrendedPhaseResidualMinMs, 6)}~${f(steady.detrendedPhaseResidualMaxMs, 6)}ms다.
- 평균 템포 제거 후 **개별 간격 잔차 RMS는 ${f(steady.detrendedIntervalResidualRmsMs, 6)}ms**, 절대 잔차 99백분위는 ${f(steady.detrendedIntervalResidualAbsP99Ms, 6)}ms다.
- 위상 잔차는 각 클릭 시각과 적합 직선의 차이이며, 간격 잔차는 인접 클릭 간격에서 적합 평균 간격을 뺀 값이다. 두 지표를 혼동하지 않는다.
- 장기 +10.875ms는 지속적인 미세 템포/클록 비율 차이이고, 매번 지연이 크게 누적되거나 중간에 수십~수백ms씩 밀리는 현상과는 다르다. 이 녹음만으로 어느 장치의 클록이 정확한지는 알 수 없다.

## 6. 주요 이상·불확실 구간

| 원본 시간축 시각 | 전후 간격 | 분류와 근거 |
|---|---|---|
| 00:00:06.634 → 00:00:07.623 | 989.125ms, 그다음 1000.000ms | **시작 직후 짧은 간격 1회**. 원본/필터본에서 함께 보인다. 그 뒤 계속 빨라지는 현상은 아니다. 재생 명령 시각이 없어 원인은 확정하지 않는다. |
| 00:00:12.623 | 앞 1000.125ms / 뒤 999.875ms | 원본의 잡음 기준 검출이 필터본보다 0.250ms 늦다. 출력 지연으로 단정하지 않는다. |
| 00:00:15.623 | 필터본 앞 1000.125ms / 뒤 999.875ms | 원본 시작점 검출은 00:00:15.625 근처로 1.750ms 늦어진다. 원본 지역 SNR 약 11.8dB. 주변 잡음으로 인한 시각 불확실성으로 분리하며, 누락된 박으로 세지 않는다. |
| **${extra.sourceTimestamp}** | 원본 기준 직전 ${extra.previousRawClick}에서 ${f(extra.gapAfterPreviousClickMs, 3)}ms 뒤, 다음 ${extra.nextRawClick}까지 ${f(extra.gapUntilNextClickMs, 3)}ms | **추가 충격음 후보**. 원본의 미반올림 검출 시각은 ${extra.rawOnsetSeconds.toFixed(6)}초다. 아래 음색/채널 근거로 주변 소음 가능성이 높지만 중복 클릭 여부를 확정하지 않는다. |
| 00:17:31.630 | 앞 1000.000ms / 뒤 1000.000ms | 주 클릭 이전의 약한 신호가 낮은 임계값에서 먼저 잡힐 수 있어 원본을 재확인했다. 주 클릭 자체의 타이밍 이상 근거는 없다. |

### 15:04.427의 추가음

평소 클릭은 좌측이 더 강하고 1~6kHz에 에너지가 몰린 약 18ms 본체다. 추가음은 우측이 더 강하고 저역 비중·감쇠 꼬리가 다르다. 앞의 주 클릭과 18ms 원본 파형을 ±1ms 이동하며 정규화 상관을 계산하면 다음과 같다. 0.99 정도로 닮는 평소 클릭과 달리 추가음은 같은 파형으로 보기 어렵다.

| 비교 | 좌측 상관 | 우측 상관 |
|---|---:|---:|
| 다음 평소 클릭 | ${f(validation.correlations[0].normalizedCorrelationWithin1Ms, 4)} | ${f(validation.correlations[2].normalizedCorrelationWithin1Ms, 4)} |
| 추가 충격음 | ${f(validation.correlations[1].normalizedCorrelationWithin1Ms, 4)} | ${f(validation.correlations[3].normalizedCorrelationWithin1Ms, 4)} |

따라서 **“중복 재생 확정”이 아니라 “성격이 다른 추가 충격음 1회”**로 남긴다. 같은 시각의 화면/기기 기록이 없으므로 소리의 발생 주체를 확정할 수 없다.

## 7. 원본·채널·시작점 기준 교차 검증

아래는 첫 간격 이후 통계다. 시간차 99백분위는 기본 필터본 결과와 각 대체 검출 결과의 간격 차이다.

| 대체 검출 | 표준편차 ms | 최소 ms | 최대 ms | 기본 대비 간격 차이 절대 99백분위 ms |
|---|---:|---:|---:|---:|
${variants}

원본의 998.125/1001.875ms 극값은 잡음이 큰 15초 부근의 임계값 교차 차이와 대응하며 필터본·좌우 결과에 그대로 재현되지 않는다. 실제 박자 지연으로 분류하지 않았다. 3%처럼 낮은 기준도 잡음을 일찍 잡을 수 있어, 한 가지 임계값의 극값만으로 엔진 오류를 주장하지 않는다.

합성 신호의 알려진 시작점과 1000.250ms 간격을 복원했고, 먼저 나오는 약한 임펄스를 주 클릭으로 오인하지 않는지 검사했다. 64KiB/4MiB 읽기 청크에서 계산한 포락선도 완전히 같았다. 임펄스를 2,048샘플 경계의 앞뒤로 옮겨도 정렬한 필터 응답이 샘플별로 동일했다. 검증 결과는 method-validation.json에 기록했다.

## 8. 누락·정지·중복에 대한 판단

- 주 클릭 ${m.count}개 사이에 **1.5초 초과 간격 ${m.longIntervalCandidates}개**, **0.5초 미만 간격 ${m.shortIntervalCandidates}개**다. 정상 연속 구간 안에서 누락·재생 정지의 적극적인 증거는 발견하지 못했다.
- 40ms 분리 검사에서는 추가 충격음 1개가 검출됐다. 성격은 다르지만 녹음만으로 중복 재생을 완전히 부정할 수 없으므로 의심 자료로 보존했다.
- 시작 전/마지막 뒤의 신호는 재생 명령 시각이 없어 누락으로 판단하지 않았다.
- 매우 약한 클릭, 다른 소리에 완전히 가려진 클릭, 40ms보다 촘촘하게 겹친 신호까지 완벽히 분리했다는 주장은 하지 않는다. 통상적인 하위 분할의 연속 패턴은 관찰되지 않았다.

## 9. 한계와 확인되지 않은 조건

- 샘플 격자는 1/48,000초 = 20.833마이크로초지만, 실제 시작점 판정은 0.5ms 창·0.125ms 이동을 사용한다. 음향적 시작점은 임계값 정의와 잡음에 따라 달라진다.
- 0.125ms보다 작은 표준편차 수치를 절대 측정 정확도나 실제 오디오 하드웨어의 지터 상한으로 해석하면 안 된다. 잡음 구간은 더 불확실하다.
- 녹음 장치 클록, 재생 장치 클록, 오디오 경로, 스피커/마이크 위치가 섞인다. 약 6ppm의 미세 비율 차이를 브라우저 스케줄러 문제라고 특정할 수 없다.
- 브라우저·버전, OS·기기, 앱 버전/설정, 유선·Bluetooth 여부, 탭 전경/백그라운드/절전 상태와 동시 소음 조건은 이 파일만으로 확인되지 않았다.
- 녹음에는 재생 버튼 명령 시각이 없으므로 **절대 출력 지연**을 측정할 수 없다. 화면과 소리의 동기 문제도 판단하지 않았다.
- 수치·파형·주파수 분석을 수행했으며 실제 기기에서 청취했다고 보고하지 않는다. 앱 코드·사운드·설정·스케줄러는 수정하지 않았다.

## 10. 측정 자료와 재현

- click-detections.csv: 모든 주 클릭의 필터본·원본·좌우 시작점, 잡음/SNR와 임계값.
- intervals.csv: 원본 시간축의 시:분:초.밀리초, 간격, 1초 대비 편차, 고정 격자·추세 제거 잔차.
- minute-summary.csv: 파일의 분 단위 클릭 수·간격 통계와 정상 구간 60 BPM 격자 편차.
- crosscheck-regions.csv: 시작·소음·의심 구간의 전후 간격과 원본 대조.
- timing-summary.json, signal-summary.json, filtered/signal-summary.json, method-validation.json: 수치와 방법.
- source-integrity.json: 원본 SHA-256과 실행 도구 버전.
- 재현 스크립트와 명령은 reproduce/README.md에 있다.

대용량 PCM과 원본 녹음은 결과 ZIP에 포함하지 않았다. 원본 파일을 로컬에 둔 뒤 명령을 다시 실행하면 전체 포락선도 생성된다. 분석용 필터본은 임시 파일이며 원본을 대체하지 않는다.

원본 SHA-256: \`${sha256}\`

도구: ${versions.node}, ${ffmpeg}
`;
fs.writeFileSync(path.join(root, "report.ko.md"), report);
const reproduce = path.join(root, "reproduce"), scripts = path.join(reproduce, "scripts");
fs.mkdirSync(scripts, { recursive: true });
for (const name of ["analyze-browser-metronome-wav.cjs", "summarize-browser-metronome-analysis.cjs",
  "verify-browser-metronome-analysis.cjs", "write-browser-metronome-report.cjs"])
  fs.copyFileSync(path.join("scripts", name), path.join(scripts, name));
fs.writeFileSync(path.join(reproduce, "README.md"), `# 재현 방법

외부 패키지 없이 Node.js와 FFmpeg 6.1.x를 사용한다. 재현 스크립트의 인수는 원본 PCM WAV, 분석 폴더, 임시 필터본 경로다.

1. ZIP의 reproduce/scripts 안 파일을 작업 폴더의 scripts/에 복사한다.
2. 사용자의 원본 WAV를 attached_assets/WAAV0002_1796498852567.WAV 위치에 둔다. 아래 필터본 경로는 없던 임시 파일이어야 한다. 원본을 출력 경로로 지정하지 않는다.
3. 작업 폴더에서 다음 명령을 실행한다.

\`\`\`sh
node scripts/analyze-browser-metronome-wav.cjs
ffmpeg -hide_banner -loglevel error -i attached_assets/WAAV0002_1796498852567.WAV -af 'highpass=f=300:poles=2,lowpass=f=8000:poles=2' -c:a pcm_s16le /tmp/browser-metronome-bandpass.wav
node scripts/analyze-browser-metronome-wav.cjs /tmp/browser-metronome-bandpass.wav generated-artifacts/browser-metronome-analysis/filtered
node scripts/summarize-browser-metronome-analysis.cjs
node scripts/verify-browser-metronome-analysis.cjs
node scripts/write-browser-metronome-report.cjs
\`\`\`

생성된 데이터는 generated-artifacts/browser-metronome-analysis/에 남는다. 첫·마지막 클릭 범위를 임의로 시간 자르지 않고 강한 피크에서 검출하며, 1초 격자에 스냅하지 않는다. 보조 도구는 명시된 48kHz/16비트/2채널 입력을 대상으로 한다. 전체 포락선 두 개는 약 82MB, 임시 PCM 필터본은 약 338MB다. ZIP에는 이 큰 파일과 원본을 제외했다. 검증용 합성 파일과 노이즈 수치는 분석용이며 사용자 녹음을 바꾸지 않는다.

원본 SHA-256: ${sha256}
`);
// Small, user-facing measurement deliverables must survive task merges.
// Do not retain the original, filtered PCM, 80 MB envelopes or synthetic test files in Git.
const retained = "docs/measurements/browser-metronome";
fs.mkdirSync(path.join(retained, "filtered"), { recursive: true });
fs.mkdirSync(path.join(retained, "reproduce"), { recursive: true });
for (const name of ["report.ko.md", "click-detections.csv", "intervals.csv", "minute-summary.csv",
  "crosscheck-regions.csv", "timing-summary.json", "method-validation.json", "signal-summary.json",
  "source-integrity.json", "filtered/signal-summary.json", "reproduce/README.md"])
  fs.copyFileSync(path.join(root, name), path.join(retained, name));
console.log(path.join(root, "report.ko.md"));
