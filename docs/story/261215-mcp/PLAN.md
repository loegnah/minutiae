# 데스크톱 전용 MCP 서버 플러그인 `minutiae-mcp` 추가

- **Goal**: 새 플러그인 `minutiae-mcp`(`apps/mcp`)가 데스크톱 Obsidian이 켜져 있는 동안 `127.0.0.1:44000/mcp`에 MCP 서버를 연다. Claude Code 같은 MCP 클라이언트는 이 서버로 트래커의 진행 중 이슈 목록과 이슈 본문을 읽는다. 모바일에서는 이 플러그인이 로드되지 않는다.
- **Success criteria**:
  - `bun run build`가 `dist/minutiae-mcp/`에 `main.js`, `manifest.json`, `styles.css`를 만들고, `main.js`에 남는 `require`는 `obsidian`과 Node 내장 모듈뿐이다.
  - `script/build.ts`를 바꾼 뒤에도 기존 세 플러그인의 `main.js`가 바꾸기 전과 바이트 단위로 같다.
  - `bun run lint`, `bun run typecheck`, `bun test`가 통과한다.
  - Obsidian에서 플러그인을 켜면 MCP 클라이언트의 `list_issues` 호출이 볼트의 `progressing` 이슈를 상위 프로젝트·이니셔티브·Area 이름과 함께 돌려주고, `get_issue`가 이슈 본문을 돌려준다.
  - 토큰이 없거나 틀린 요청은 `401`, `Origin` 헤더가 있는 요청은 `403`을 받는다.
  - 설정 탭에서 포트를 바꾸면 서버가 새 포트로 다시 열리고, 포트를 열지 못하면 Notice가 뜬다.
  - `apps/mcp/manifest.json`이 `isDesktopOnly: true`다.
- **Out of scope**: 쓰기 tool(상태 변경, 이슈 생성, 본문 수정). Obsidian이 꺼져 있을 때의 동작(stdio 서버). 트래커 외 플러그인의 tool과 provider 등록 구조. SSE 스트리밍과 세션. 공식 스토어 배포.
- **Phase order & dependencies**: Phase 1 (트래커 공개 API) -> Phase 2 (빌드 target 분기와 `minutiae-mcp` HTTP 서버) -> Phase 3 (MCP 프로토콜과 tool) -> Phase 4 (문서).

목표 구조:

```text
packages/shared/src/trackerApi.ts   TrackerApi 계약 타입 (트래커가 구현, minutiae-mcp가 사용)
apps/tracker/src/api.ts             createTrackerApi(store): TrackerApi
apps/mcp/
  manifest.json                     id minutiae-mcp, isDesktopOnly true
  styles.css
  src/main.ts                       Plugin 수명주기, 서버 시작·재시작·정지
  src/settings.ts                   port(44000), token, 설정 탭
  src/httpServer.ts                 node:http 서버, 인증·Origin·메서드 검사
  src/protocol.ts                   JSON-RPC 디스패치 (initialize, ping, tools/list, tools/call)
  src/tools.ts                      list_issues, get_issue
  test/
```

## Phase 1: 트래커 공개 API 추가

- **Depends on**: None
- **Files**:
  - [x] Create `packages/shared/src/trackerApi.ts`
  - [x] Edit `packages/shared/src/index.ts`
  - [x] Create `apps/tracker/src/api.ts`
  - [x] Edit `apps/tracker/src/main.ts`
  - [x] Create `apps/tracker/test/api.test.ts`
- **Changes**:
  - [x] `trackerApi.ts`: `TRACKER_PLUGIN_ID = "minutiae-tracker"`, `TrackerApi`(`version: 1`, `listIssues(filter)`, `getIssue(id)`), `TrackerIssueSummary`, `TrackerIssueDetail` 타입을 정의한다. 상태는 `string`으로 받고 검증은 트래커가 한다.
  - [x] `createTrackerApi(store)`: `listIssues({ status })`는 기본값 `progressing`으로 이슈를 거르고 `compareIssuesManual` 순서로 돌려준다. 잘못된 상태 값이면 허용 값 목록을 담은 오류를 던진다.
  - [x] 요약 DTO는 `id`, `title`, `status`, `priority`, `labels`, `project`/`initiative`/`area`(`{ id, title }` 또는 `null`, `resolveIssueAncestry`로 구한다), `createdAt`/`startedAt`/`completedAt`(ISO 문자열 또는 `null`), `filePath`를 담는다.
  - [x] `getIssue(id)`는 요약 DTO에 `store.readIssueBody(id)`로 읽은 `body`를 더하고, 없는 id면 `null`을 돌려준다.
  - [x] `MinutiaeTrackerPlugin`에 `api: TrackerApi` 필드를 두고 `onload`에서 만든다.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint && bun run typecheck && bun test`
  - [x] Real-surface check: `api.test.ts`가 메모리 볼트에 이슈를 만들고 상태 필터, 상위 계층 이름, 본문, 없는 id, 잘못된 상태 값을 확인한다. Obsidian 화면 확인은 Phase 3에서 MCP 호출로 함께 한다.
- **You see**: `bun test apps/tracker/test/api.test.ts`가 통과한다.
- **Notes**: None.

## Phase 2: 빌드 target 분기와 `minutiae-mcp` HTTP 서버

- **Depends on**: Phase 1
- **Files**:
  - [x] Edit `script/build.ts`
  - [x] Create `apps/mcp/manifest.json`
  - [x] Create `apps/mcp/styles.css`
  - [x] Create `apps/mcp/src/main.ts`
  - [x] Create `apps/mcp/src/settings.ts`
  - [x] Create `apps/mcp/src/httpServer.ts`
  - [x] Create `apps/mcp/test/httpServer.test.ts`
- **Changes**:
  - [x] `script/build.ts`: manifest의 `isDesktopOnly`가 `true`인 앱은 `target: "node"`, 나머지는 지금처럼 `target: "browser"`로 빌드한다.
  - [x] `settings.ts`: `port`(기본 `44000`)와 `token`을 저장한다. 토큰이 비어 있으면 `crypto.getRandomValues`로 만들어 저장한다. 설정 탭에 포트 입력(1024-65535만 허용), 토큰 재발급 버튼, 토큰이 들어간 `claude mcp add --transport http minutiae ...` 명령과 복사 버튼을 둔다.
  - [x] `httpServer.ts`: `startHttpServer({ port, token, handle })`가 `require("node:http")`로 `127.0.0.1`에 서버를 연다. `Origin` 헤더가 있으면 `403`, 토큰이 틀리면 `401`, `POST`가 아니면 `405`, JSON 파싱 실패는 `400`과 JSON-RPC `-32700`을 돌려준다. 이 Phase의 `handle`은 자리만 잡는다.
  - [x] `main.ts`: `onload`에서 서버를 열고 `onunload`에서 닫는다. 포트를 바꾸면 닫고 다시 연다. `listen` 오류(`EADDRINUSE` 등)는 포트 번호를 담은 Notice로 알린다.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint && bun run typecheck && bun test`
  - [x] Real-surface check: `build.ts`를 바꾸기 전후에 `bun run build`를 돌려 `cmp`로 기존 세 `main.js`가 같은지 확인한다. `dist/minutiae-mcp/main.js`의 `require` 목록이 `obsidian`과 Node 내장 모듈뿐인지 확인한다. `httpServer.test.ts`는 실제 서버를 빈 포트로 열어 `401`, `403`, `405`, `400`, 사용 중인 포트의 오류를 확인한다.
- **You see**: `dist/minutiae-mcp/main.js`에 `require("node:http")`가 남고 기존 번들은 바뀌지 않는다.
- **Notes**: `build.ts` 변경 전후 `cmp` 결과 기존 세 `main.js`가 같았다. `dist/minutiae-mcp/main.js`(5,068 B)의 `require`는 `obsidian`, `node:http`뿐이다. Electron에서의 `require("node:http")` 동작은 Phase 3 배포 확인으로 넘긴다.

## Phase 3: MCP 프로토콜과 tool 연결

- **Depends on**: Phase 2
- **Files**:
  - [x] Create `apps/mcp/src/protocol.ts`
  - [x] Create `apps/mcp/src/tools.ts`
  - [x] Edit `apps/mcp/src/main.ts`
  - [x] Create `apps/mcp/test/protocol.test.ts`
  - [x] Create `apps/mcp/test/mcpClient.test.ts`
  - [x] Edit `package.json` (`@modelcontextprotocol/sdk` devDependency, 테스트 클라이언트 전용)
- **Changes**:
  - [x] `protocol.ts`: `handleRpcMessage(message, tools)`가 `initialize`(지원 버전 목록에서 협상, 모르는 버전이면 최신 지원 버전), `ping`, `tools/list`, `tools/call`을 처리하고 그 밖의 메서드는 `-32601`을 돌려준다. `id`가 없는 알림에는 응답하지 않고 HTTP `202`를 준다.
  - [x] `tools.ts`: `list_issues`(`status` 선택, 기본 `progressing`)와 `get_issue`(`id` 필수)를 정의한다. 호출마다 `app.plugins.getPlugin(TRACKER_PLUGIN_ID)?.api`로 트래커를 찾고, 없으면 `isError: true`와 "Minutiae Tracker plugin is not enabled" 결과를 돌려준다.
  - [x] `main.ts`가 `handle`에 `handleRpcMessage`를 연결한다.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint && bun run typecheck && bun test`
  - [x] Real-surface check: `mcpClient.test.ts`가 실제 서버를 열고 공식 SDK 클라이언트로 `initialize`, `tools/list`, `list_issues`, `get_issue`, 트래커가 없을 때의 `isError`를 확인한다. 이어서 `bun run build && bun run deploy` 후 데스크톱 Obsidian에서 플러그인을 켜고 OMP에 등록해 `list_issues`를 호출한다.
- **You see**: OMP의 `list_issues` 결과에 볼트의 `progressing` 이슈가 상위 프로젝트 이름과 함께 나온다.
- **Notes**:
  - `@minutiae/shared`의 `index.ts`가 `obsidian`을 import해서 `bun test`에서 계약 상수를 불러오지 못했다. 계약은 `@minutiae/shared/trackerApi` 하위 경로 export로 옮겼다.
  - 설정 정규화와 등록 명령 생성을 `apps/mcp/src/config.ts`로 분리했다. `settings.ts`는 `obsidian`을 import해서 테스트할 수 없기 때문이다.
  - 리뷰(정확성, 보안)에서 P3 4건이 나와 고쳤다. 시작과 정지를 한 줄로 직렬화하고 unload 뒤에는 시작하지 않는다. `close()`를 `closeAllConnections`보다 먼저 부른다. `data.json`의 토큰이 64자리 hex가 아니면 다시 만들고 등록 명령의 헤더를 작은따옴표로 감싼다. 범위를 벗어난 타임스탬프는 `null`로 돌려준다.
  - 실제 `dist/minutiae-mcp/main.js`를 Node에서 가짜 `obsidian` 모듈로 로드해 확인했다. `initialize`와 `list_issues`가 응답했고, 포트 충돌 시 Notice가 떴고, 포트를 두 번 연달아 바꾸면 마지막 포트만 열렸고, unload 뒤에는 모든 포트가 닫혔다.
  - SDK 클라이언트 통합 테스트(`mcpClient.test.ts`)는 통과했다.
  - 사내 정책으로 Claude Code에서는 MCP를 쓸 수 없어 OMP로 확인했다. 사용자가 데스크톱 Obsidian에 배포해 OMP에서 `list_issues --status progressing`이 동작함을 확인했다. Electron에서 `require("node:http")`도 이 확인으로 동작이 입증됐다.
  - OMP 사용 피드백을 반영했다. 응답에 `absolutePath`(`FileSystemAdapter.getBasePath()` + `filePath`)를 더했고, tool 설명에 `body`, `filePath`, 시각 필드가 `null`인 경우의 뜻을 적었다. 설정 탭의 Claude Code 등록 명령을 `Copy token`, `Copy MCP config`(`mcpServers` 항목)로 바꿨다.

## Phase 4: 문서 갱신

- **Depends on**: Phase 3
- **Files**:
  - [x] Edit `README.md`
  - [x] Edit `docs/INDEX.md`
- **Changes**:
  - [x] `README.md` 플러그인 목록과 구조에 `minutiae-mcp`를 추가하고, MCP 클라이언트 등록 예시를 적는다.
  - [x] `script/build.ts`의 target 분기 규칙(`isDesktopOnly`)을 README의 새 플러그인 추가 절차에 적는다.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint`
  - [x] Real-surface check: README의 `mcpServers` 예시대로 OMP에 등록하면 `minutiae` 서버의 tool이 동작한다.
- **You see**: README만 읽고 OMP 등록부터 `list_issues` 호출까지 할 수 있다.
- **Notes**: Claude Code 등록 명령 대신 OMP `mcpServers` 예시로 README를 바꿨다.

## Appendix A. Prototype evidence

- 스크래치 경로: `/private/tmp/claude-502/-Users-hg-project-obsidian-plugin-minutiae/c5604eaf-0eb7-4cea-8e4c-96faa77155c3/scratchpad/prototype-mcp/` (`sdk.ts`, `raw.ts`, `rawreq.ts`, `build.ts`, `client.ts`). `@modelcontextprotocol/sdk@1.32.2`, Bun 1.4.5, Node 26.13.1.
- 저장소 빌드 설정(`cjs`, external 내장 모듈, minify)으로 묶은 결과:

  | 변형                                  | `target: "browser"`                                  | `target: "node"`                                                                                 |
  | :------------------------------------ | :--------------------------------------------------- | :----------------------------------------------------------------------------------------------- |
  | SDK + `StreamableHTTPServerTransport` | 빌드 실패 (`@hono/node-server`의 `node:http` import) | 406.8 KiB, `ajv/dist/runtime/*`, `ajv-formats`, `node:http`, `node:http2`, `node:stream` require |
  | 직접 구현, `import`                   | 빌드 실패 (`createServer` export 없음)               | 1.7 KiB, `node:http` require                                                                     |
  | 직접 구현, `require("node:http")`     | 196.5 KiB, `require` 없음 (polyfill이 들어감)        | 1.7 KiB, `node:http` require                                                                     |

- SDK 클라이언트로 두 `node` 번들을 Node에서 실행해 호출한 결과가 같았다: `protocol 2025-11-25`, `tools list_issues`, `list_issues` 결과 `ISS-1`, 토큰 없음 `401`, `Origin` 있음 `403`.
- 확인하지 못한 것: 데스크톱 Obsidian(Electron)에서 `require("node:http")`가 동작하는지. Phase 2의 배포 확인에서 처음 실행된다.

## Appendix B. Alternatives rejected

See [INTENT.md](./INTENT.md).

- **트래커 소스를 `minutiae-mcp`에서 직접 import** — 트래커 모델 전체가 MCP 번들에 들어가고, 실행 중인 트래커 인스턴스의 인덱스를 쓸 수 없다. 계약 타입만 `@minutiae/shared`에 둔다.
- **상태 목록을 공용 패키지에 복제** — `ISSUE_STATUSES`가 두 곳에 생긴다. 상태 검증은 트래커 API가 하고 오류 메시지에 허용 값을 담는다.
- **앱마다 빌드 설정 파일 추가** — 지금 target이 달라야 하는 기준은 Node 내장 모듈을 쓰는지뿐이고, 이는 `isDesktopOnly`와 같다.

## Appendix C. Risks

- **Electron에서 `require("node:http")` 실패** (Phase 2) — 배포 직후 개발자 콘솔에 `require` 오류가 없는지와 `curl` 응답을 본다. 실패하면 `window.require`를 쓰도록 바꾼다.
- **`target: "node"` 번들이 Obsidian 렌더러에서 다르게 동작** (Phase 2) — `process`나 `import.meta` 처리 차이가 생길 수 있다(추정). 같은 배포 확인에서 플러그인 로드 오류를 본다.
- **MCP 프로토콜 버전 변경** (Phase 3) — 새 클라이언트가 모르는 버전을 요청하면 최신 지원 버전으로 답한다. 클라이언트가 그 버전을 거부하면 지원 목록을 늘린다.
- **`app.plugins` 비공개 API 변경** (Phase 3) — 공개 타입에 없는 API다. 찾지 못하면 트래커가 꺼진 경우와 같은 `isError` 결과를 돌려 서버는 계속 동작한다.
- **토큰 노출** (Phase 4) — `.mcp.json`을 커밋하면 토큰이 저장소에 남는다. README 예시는 환경 변수를 쓴다.
- **Linux에서 포트 충돌** (Phase 2) — `44000`이 Linux 기본 임시 포트 범위에 있다. Notice로 알리고 사용자가 포트를 바꾼다.
