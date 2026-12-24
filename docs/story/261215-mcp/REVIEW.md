# Obsidian 로컬 MCP 서버 플러그인 추가

- **Finished**: 2026-12-15
- **Status**: Done
- **Result**: 데스크톱 전용 플러그인 `minutiae-mcp`가 Obsidian 안에서 `127.0.0.1:44000/mcp`에 MCP 서버를 열고, 트래커 공개 API로 `list_issues`, `get_issue`를 제공한다. `bun test` 203개, SDK 클라이언트 통합 테스트, Node에서 실제 번들 로드, 사용자의 OMP 호출로 확인했다.

## What went differently than expected

- Bun의 `target: "browser"`는 external에 있는 `node:http`도 polyfill로 바꾼다 — 프로토타입에서 발견해 `isDesktopOnly` 앱만 `target: "node"`로 빌드하게 했다.
- `@modelcontextprotocol/sdk`는 번들에 `ajv` `require`를 남겨 플러그인에서 쓸 수 없었다 — JSON-RPC를 직접 구현했고 SDK는 테스트 클라이언트로만 쓴다.
- `@minutiae/shared`의 `index.ts`가 `obsidian`을 import해서 `bun test`에서 계약 상수를 불러오지 못했다 — 계약을 `@minutiae/shared/trackerApi` 하위 경로로 분리했다.
- 사내 정책으로 Claude Code에서 MCP를 쓸 수 없었다 — 설정 탭과 README를 클라이언트 중립적인 `mcpServers` 항목과 OMP 예시로 바꿨다.
- OMP 사용 피드백 중 실제 서버 문제는 `filePath`가 볼트 상대 경로라는 점뿐이었다 — `absolutePath`를 더했다. 빈 `body`와 `null` `startedAt`은 노트 데이터 그대로였다.

## Insights

- Node 내장 모듈을 쓰는 플러그인은 `isDesktopOnly: true`로 두면 빌드 target도 함께 정해진다 — [개발 가이드의 새 플러그인 추가](../../guide/development.md#새-플러그인-추가) 4단계에 적었다.
- 다른 플러그인과의 계약은 `obsidian`을 import하지 않는 하위 경로 모듈에 두어야 양쪽 모두 테스트할 수 있다.

## Watch out next time

- 서버 시작과 정지는 비동기라 겹치면 닫히지 않는 서버가 남는다. 시작·정지를 한 줄로 직렬화하고 unload 뒤에는 시작하지 않는다(`apps/mcp/src/main.ts`).
- `server.closeAllConnections`는 Node 18.2 이상에만 있다. `close()`를 먼저 부른다.
- `data.json` 값은 외부에서 바뀔 수 있으니 클라이언트 설정에 들어가는 토큰은 형식을 검사한다.

## Follow-up

- 트래커에서 제목을 바꿔도 파일 이름은 그대로라 제목과 파일 이름이 어긋날 수 있다(`store.ts`에 이름 변경 코드 없음). MCP 범위 밖의 트래커 과제다.
- 쓰기 tool(상태 변경 등)은 이번 범위에서 뺐다.

## Related Docs

- [`./PLAN.md`](./PLAN.md) — phase-by-phase record
- [`./INTENT.md`](./INTENT.md) — options weighed
- [`../261211-tracker/`](../261211-tracker/) — 트래커 데이터 모델
- [`README.md`](../../../README.md) — 플러그인 설명, MCP 클라이언트 등록
- [`docs/guide/development.md`](../../guide/development.md) — 빌드 target 규칙
