# Atlas Key 타입 추가

- **Finished**: 2026-12-27
- **Status**: Done
- **Result**: Atlas에 `Key` 타입을 추가해 본문 코드블럭 저장, 원문 숨김, 동적 복수 추가(아이디·비밀번호·OAuth·API key·`.env`), 교차 계정 자동완성, 포커스 자동 마스킹 해제, `MarkdownRenderer` 서식 메모, MCP·CLI·Search 비밀 차단을 구현했다. `bun run lint`, `bun run typecheck`, `bun test`(861건), `bun run build`를 모두 통과했다.

## What went differently than expected

- 처음에는 모든 구조화 항목을 frontmatter에 두는 안을 검토했으나 사용자 피드백으로 재검토해 평평한 frontmatter + 본문 코드블럭 + 원문 숨김 + `MarkdownRenderer` 전환 메모 구조로 바꿨다. 목업([mockup.html](./mockup.html))으로 두 방식을 비교해 확정하는 단계가 추가됐다.
- 교차 모델(`claude/opus`) 리뷰에서 4건의 중요한 결함이 나왔다. 아이디 자동완성에서 첫 항목 자동 선택으로 `Enter` 시 비밀번호가 덮어씌워지는 문제, `<input>`이 멀티라인 API key의 줄바꿈을 잘라내는 문제, `.env` 마스킹 상태가 리렌더 때 풀리는 문제, Minutiae Search가 `key` 노트 본문을 검색 결과 발췌에 평문 노출하는 문제였다. 모두 수정하고 회귀 테스트를 추가했다.
- `bun run format`이 `keyDocument.ts`를 바꾼 뒤 커밋하지 않아 워킹 트리에 포맷 diff가 남았던 실수를 리뷰에서 잡아 함께 정리했다.

## Insights

- `MINUTIAE_OBJECT_TYPES`에 `api: boolean`을 두고 `ATLAS_ENTITY_TYPES`와 `api.ts`의 가시성 검사(`visible`, `linkedObject`, `incomingRefs`)를 모두 이 플래그에서 파생하면, `Secret`을 꺼도 비공개 타입의 존재와 링크가 MCP·CLI로 새지 않는다.
- CommonMark에서 정보 문자열에 백틱이 든 줄(예: ```` ```env FOO=1``` ````)은 펜스 시작이 아니라 인라인 코드 스팬이다. 이를 펜스 스캔 루프 앞에서 먼저 걸러야 뒤따르는 정상 코드블럭이 삼켜지지 않는다.
- `PageMounter`가 파일 저장 뒤 전체 레이아웃을 다시 그리므로 `.env` 마스킹이나 비밀번호 고정 보기 같은 일시 UI 상태는 카드 클로저가 아니라 정규화 경로별 맵에 유지해야 편집 뒤에도 유지된다.

## Watch out next time

- `Key`처럼 비밀을 본문에 저장하는 타입을 추가할 때는 `AtlasApi`뿐 아니라 `apps/search/src/noteStore.ts`처럼 볼트 본문을 읽는 로컬 플러그인도 함께 점검해야 한다.
- `fakeDom.ts`는 HTML `<input>`의 개행 제거, 실제 브라우저 포커스 이동, `MarkdownRenderer.render` 동작을 시뮬레이션하지 못한다. UI 구현 뒤에는 실제 Obsidian 볼트에서 배포 확인이 필요하다.
- `bun run format`은 파일을 수정하므로 검증 명령의 맨 앞(커밋 전)에 실행하고 `git status`로 깨끗한 상태를 확인한다.

## Follow-up

- 실제 Obsidian 볼트에 `bun run deploy`로 배포해 라이브 환경에서 생성 모달 `Secret` 기본값, OAuth 피커, `MarkdownRenderer` 서식 렌더링·내부 링크 클릭, 팝아웃 창 편집을 최종 확인한다.

## Related Docs

- [`./INTENT.md`](./INTENT.md) — 초기 문제 정의와 대안 비교
- [`./PLAN.md`](./PLAN.md) — Phase 1~3 구현 계획과 진행 기록
- [`./mockup.html`](./mockup.html) — 저장 구조와 UI 비교 인터랙티브 목업
