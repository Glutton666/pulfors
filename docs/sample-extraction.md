# 샘플 추출

## 사용 위치와 순서

**실험실 → 드럼 패드 → 사운드 보관함 · 샘플 추출**에서 연다. 공통 설정에는 진입점을 두지 않는다.

1. **새 샘플 추출**을 누르고 음원 파일·지원 영상 파일·마이크 녹음 중 선택한다.
2. 파형에서 사용할 구간을 먼저 지정한다. 위쪽 시작 손잡이·아래쪽 끝 손잡이, 시간 입력, 0.01초 조절과 **배율** 표시가 있는 확대·축소를 지원한다.
3. 필요한 경우 **선택 구간에서 타격음 찾기**를 누른다. 후보를 누르면 해당 구간으로 이동해 미리 듣고 시작·끝을 다시 조정할 수 있다. 다른 후보와 이전 범위로 돌아갈 수도 있다.
4. **구간 확정**을 누르면 원본 듣기 아래 목록에 담긴다. 원본 전체는 그대로 남으므로 같은 음원에서 계속 구간을 담을 수 있다. 목록의 각 구간은 다시 듣기·조정·빼기가 가능하다.
5. 다음 단계에서 구간별로 이름·시작·끝·앞 무음 제거·끝 페이드·음량 맞춤·선택 대역을 각각 편집하고 원본/효과를 비교한다. 효과는 공통 순수 함수로 미리 계산한다.
6. 확인 후 **각각 보관함에 저장**한다. 소리마다 독립 파일·원본 여유 구간·편집 설정을 저장한다.
7. 독립 보관함에서 여러 소리를 선택해 보관함 세트로 묶거나, 지정한 드럼 패드부터 순서대로 넣는다. 드럼 패드에 넣은 뒤 기존 드럼 패드 저장으로 확정한다.
8. 필요할 때만 **메트로놈 사운드 세트 만들기**를 고르고 S/A/N 소리를 직접 배치한다. 개별 저장·보관함 세트 구성만으로 메트로놈 세트를 만들거나 선택하지 않는다. 기존 메트로놈 세트를 교체하는 경우 안내한다.
9. 보관함의 수정으로 다시 열면 이전 범위·효과·이름을 불러온다.

악기 분리는 하지 않는다. 겹친 구간은 개별 구간으로 함께 담을 수 있다. 같은 순간에 섞인 소리는 저역·중역·고역 필터로 원하는 대역을 강조할 수 있지만, 같은 대역의 목소리나 악기를 완전히 분리하지는 않는다. 원본은 유지한다. 악기 이름표와 자동 S/A/N 변형 생성은 없다.

## 입력과 보관 제한

- 파일 입력: 최대 25MB, 최대 2분. 파일 크기를 알 수 없거나 재생 시간을 확인할 수 없는 파일은 거부한다.
- PCM 할당 전에 플레이어 메타데이터로 길이를 확인하고, 디코딩 후에도 길이를 다시 확인한다.
- 녹음: 최대 2분. 마이크 권한이 필요하며 중지 후 같은 파형 편집기로 이동한다.
- 녹음 자동 종료의 타이머·코덱 지연은 최대 10초까지 받아 앞 2분 PCM만 편집기로 넘긴다. 앱에서는 녹음기 자체의 2분 제한도 사용한다. 불러온 파일에는 이 여유를 적용하지 않는다.
- 직접 파일 링크, 서버 다운로드, 유튜브 추출은 없다.
- 한 번에 최대 32구간을 담는다. 세트는 저장된 소리 ID의 목록만 보관하며, 여러 소리가 재편집용 원본을 공유하지 않는다.
- 웹 영상은 브라우저가 오디오 트랙을 디코딩할 수 있는 형식만 지원한다. 실패 시 명확한 오류를 표시한다.
- iOS·Android의 영상 디코딩은 실기기 미확인이다. 따라서 앱 영상 입력은 비활성화한다.
- 각 샘플은 선택 구간과 앞뒤 각각 최대 3초의 가공 전 오디오를 독립 보관한다. 파일 시작·끝에서는 실제 존재하는 길이까지만 보관한다.
- 재편집 좌표는 보관한 오디오 기준이다. 재편집을 반복해도 최초 보관 범위 밖으로 확장할 수 없다.
- 원본 전체 보관, 샘플 간 원본 공유, 참조 수 관리는 추가하지 않았다.
- 선택 완료 전의 전체 입력은 메모리/기기 임시 파일로만 처리하며 편집 임시본에는 보관하지 않는다. 선택 완료 후의 잘린 소리만 기존 임시본 파일 보관 방식으로 복원할 수 있다.
- 웹 저장은 기존 저장 경로와 같은 데이터 URI, 앱 저장은 기존 보관 파일 승격 방식을 사용한다. 저장 공간 부족은 성공으로 처리하지 않고 오류를 표시한다.
- 적용된 사운드는 가공 결과의 별도 사본을 사용하므로 추출 샘플 재편집이 이미 적용한 소리를 임의로 바꾸지 않는다. 다시 적용해야 변경된다.

## 재사용·수정한 기존 코드

| 파일 | 사용 내용 |
| --- | --- |
| `lib/audio-renderer.ts` | 로컬 `loadAssetPCM`을 기존 `decodeSampleFile`과 연결. 웹 decodeAudioData·앱 react-native-audio-api 및 WAV 인코딩·미리듣기 파일 생성/해제 재사용 |
| `lib/audio-analysis-pure.ts` | 기존 BPM 계산의 온셋 계산을 분리하여 재사용. 녹음기·추출기의 파형 피크 계산 공통화 |
| `components/NoteRecorderModal.tsx` | 기존 파형 피크 계산을 공통 함수로 분리해 두 편집기가 사용. 기존 트림 손잡이의 좌표 변환·안정된 View 응답기 방식을 새 편집기에도 사용 |
| `components/setup/SetupWizard.tsx` | 단계별 화면·확인·진행·이전/다음 UI 재사용 |
| `lib/setup-draft-files.ts` | 잘린 임시 오디오 보관·승격·정리 재사용 |
| `hooks/useSetupDraft.ts` | 편집 임시본 복원·저장·명시적 버리기 재사용 |
| `lib/note-preview-playback.ts` | 취소 가능한 플레이어 로드·seek·재생 확인 재사용 |
| `lib/storage.ts` | 기존 사용자 사운드 세트 저장·재로드 검증·적용 경로 사용 |
| `lib/profile-storage.ts` | 프로필별 저장과 닫힌 프로필 쓰기 차단 재사용 |
| `components/SettingsModal.tsx` / `components/settings/SettingsSoundTab.tsx` | 기존 추출기 진입점·자동 메트로놈 적용 연결 제거 |
| `components/DrumKitModal.tsx` | 보관함 진입과 선택한 소리의 패드 배치·기존 드럼 패드 임시본 저장 연결 |
| `components/MetronomeScreenUI.tsx` | 사용자가 명시적으로 만든 메트로놈 사운드 세트의 화면 상태 갱신 |
| `lib/backup/shared.ts` | 잘린 원본·가공 결과·보관함 세트 백업, URI 재매핑, 웹 WAV의 앱 복원 확장자 보존 |
| `lib/backup/profile-validation.ts` | 복원 전 추출 샘플 메타데이터 검증 |
| `lib/i18n.data.ts` | 한국어·영어 문구 |
| `tests/audio-analysis-pure.test.ts` | 온셋 함수 분리 후 Worker 동등성 검증 유지 |
| `tests/tutorial-quest.test.tsx` | 튜토리얼 테스트와 별도 SVG 추출 화면의 테스트 경계 분리 |

## 신규 구현 파일

- `lib/sample-extraction-pure.ts`
- `lib/sample-extraction-input.ts`
- `lib/extracted-sample-types.ts`
- `lib/extracted-samples.ts`
- `lib/extraction-batch-draft.ts`
- `lib/sound-library-groups.ts`
- `hooks/useExtractionInput.ts`
- `hooks/useExtractionPreview.ts`
- `components/sample-extraction/ExtractionWaveform.tsx`
- `components/sample-extraction/ExtractionEditor.tsx`
- `components/sample-extraction/SampleExtractionModal.tsx`
- `components/sample-extraction/SoundLibraryPanel.tsx`
- `components/sample-extraction/SoundLibrarySetBuilder.tsx`

신규 검증 파일:

- `tests/sample-extraction-pure.test.ts`
- `tests/sample-extraction-input.test.ts`
- `tests/extracted-samples.test.ts`
- `tests/extraction-lifecycle.test.tsx`
- `tests/sound-library.test.ts`
- `tests/extracted-samples-native-backup.test.ts`
- `e2e/sample-extraction.spec.ts`

이 문서 외에 사용자 지정 범위와 녹음기 종료 제약을 유지하기 위한 프로젝트 메모 `.agents/memory/sample-extraction-scope.md`, `.agents/memory/recorder-duration-boundary.md`를 추가했다. 새 패키지·서버 다운로드 경로·GitHub workflow 변경은 없다.

## 검증 방법

필수 검사:

```sh
npm run typecheck
npm run typecheck:server
npm run lint
npm test -- --runInBand
```

브라우저 e2e:

```sh
SETTINGS_TEST_URL="https://$REPLIT_DEV_DOMAIN" \
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/repl/tools/bin/chromium \
EXTRACTION_VIDEO_FIXTURE=generated-artifacts/extraction-test.mp4 \
npx playwright test e2e/sample-extraction.spec.ts --reporter=line
```

영상 검증에는 오디오가 들어 있는 짧은 로컬 MP4를 `EXTRACTION_VIDEO_FIXTURE`로 전달한다. 지정하지 않으면 그 영상 코덱 테스트만 건너뛴다. 녹음 테스트는 Chromium의 가상 마이크를 사용하며 실제 기기 녹음·청취 검증을 대체하지 않는다. 생성한 영상·화면 캡처는 무시되는 `generated-artifacts/`에 두고 커밋하지 않는다.
