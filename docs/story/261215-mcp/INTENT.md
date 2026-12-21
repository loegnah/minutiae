# Obsidian 로컬 MCP 서버 플러그인 추가

- **Problem**: 에이전트(Claude Code 등)가 트래커의 진행 중(`progressing`) 이슈를 작업 맥락으로 읽어 가게 하려 한다. 지금은 사람이 이슈 내용을 복사해 붙여 넣어야 한다. 트래커 데이터는 볼트의 마크다운 노트와 frontmatter에 있고([tracker INTENT](../261211-tracker/INTENT.md)), 실행 중인 `TrackerStore`가 이를 인덱싱해 `getSnapshot()`(`apps/tracker/src/store.ts:376`)으로 내준다.
- **Direction**: See [PLAN.md](./PLAN.md).

## 확인한 사실

- 빌드는 모든 앱을 `format: "cjs"`, `target: "browser"`로 묶고 Node 내장 모듈을 external로 둔다(`script/build.ts:11-18`, `script/build.ts:47-54`). 프로토타입에서 Bun은 external 목록에 있는 `node:http`도 `target: "browser"`에서는 브라우저 polyfill로 바꿨다. `import`로 쓰면 빌드가 실패하고, `require("node:http")`로 쓰면 196.5 KiB polyfill이 들어가 `require`가 사라졌다. `target: "node"`에서만 `require("node:http")`가 번들에 남는다. 데스크톱 Obsidian에서 이 `require`가 동작하는지는 아직 실행해 보지 않았다.
- `script/build.ts`는 `apps/` 아래 `manifest.json`이 있는 폴더를 모두 빌드한다(`findApps`, `script/build.ts:25-41`). 새 앱을 추가해도 빌드 스크립트는 고치지 않는다.
- `minutiae-tracker`는 `isDesktopOnly: false`다(`apps/tracker/manifest.json`). 트래커에 서버를 넣으면 모바일 분기가 필요하다.

## Options weighed

- **Obsidian 플러그인 안에서 서버 실행** — Chosen: Obsidian이 켜져 있을 때만 동작하면 된다. 실행 중인 `TrackerStore`의 인덱스를 그대로 쓰므로 frontmatter 파싱을 다시 구현하지 않는다.
- **별도 stdio MCP 서버(볼트 파일 직접 읽기)** — Rejected: Obsidian 없이도 동작하지만 그 조건이 필요 없다. 볼트 경로와 `rootFolder`를 따로 설정해야 하고 YAML 파서가 추가로 필요하다.
- **새 플러그인 `minutiae-mcp`(`apps/mcp`, `isDesktopOnly: true`)** — Chosen: manifest 한 줄로 모바일에서 로드되지 않는다. 트래커는 모바일 지원을 유지하고, 포트·토큰·서버 수명주기는 트래커와 따로 켜고 끈다.
- **트래커 플러그인 안에 서버 추가** — Rejected: `Platform.isDesktopApp` 분기와 서버 설정이 트래커 코드에 섞인다.
- **tool 호출 시점에 트래커 공개 API 조회** — Chosen: `minutiae-mcp`가 호출마다 `app.plugins.getPlugin("minutiae-tracker")`로 트래커를 찾고 트래커가 공개한 좁은 메서드(예: `listIssues(filter)`)를 부른다. 호출 시점에 찾으므로 플러그인 로드 순서와 무관하고, 트래커가 꺼져 있으면 tool이 오류를 돌려준다. 메서드는 내부 `Issue` 타입 대신 직렬화할 수 있는 DTO(상위 프로젝트·이니셔티브·Area 이름, ISO 시각 포함)를 돌려준다. `app.plugins`는 공개 타입에 없어서 캐스트가 필요하다.
- **`minutiae-mcp`가 볼트를 직접 스캔** — Rejected: `TrackerStore`의 인덱싱과 `rootFolder` 설정을 중복한다.
- **provider 등록(각 플러그인이 `minutiae-mcp`에 tool을 등록)** — Rejected: 지금은 tool을 내놓는 플러그인이 트래커 하나뿐이다. 두 번째 플러그인이 생기면 다시 검토한다.
- **Streamable HTTP, `127.0.0.1` 바인딩** — Chosen: 플러그인 안에서는 stdio 전송을 쓸 수 없다. Claude Code에는 `claude mcp add --transport http`로 등록한다.
- **포트를 설정 탭에서 바꿀 수 있게 하고 기본값은 `44000`** — Chosen: `/etc/services`에 `44000`을 쓰는 서비스가 없고, 이 Mac에서 `127.0.0.1:44000` 바인딩이 성공했다. macOS 임시 포트 범위(`49152`-`65535`) 밖이다. Linux 기본 임시 포트 범위(`32768`-`60999`)에는 들어가서 드물게 다른 연결이 이 포트를 먼저 쓸 수 있다. 포트를 바꾸면 서버를 다시 연다.
- **Bearer 토큰 + `Origin` 검사** — Chosen: 처음 켤 때 무작위 토큰을 만들어 `data.json`에 저장하고, 설정 탭에 토큰이 들어간 등록 명령을 보여 준다. 브라우저 페이지가 localhost로 보내는 요청(DNS rebinding)을 막으려고 `Origin` 헤더를 검사한다.
- **`@modelcontextprotocol/sdk` 사용** — Rejected: 프로토타입에서 `target: "browser"`로는 빌드가 실패했고, `target: "node"`로는 407 KiB 번들에 `ajv` 모듈 `require`가 남았다. 플러그인 폴더에는 `node_modules`가 없어서 Obsidian에서 이 `require`가 실패한다.
- **JSON-RPC 직접 구현(stateless, SSE 없음)** — Chosen: 프로토타입 번들이 1.7 KiB이고 `require("node:http")`만 남는다. 공식 SDK 클라이언트로 연결해 `initialize`(프로토콜 `2025-11-25`), `tools/list`, `tools/call`이 SDK 서버와 같은 결과를 냈다.
- **읽기 전용 tool `list_issues`(기본 `status: progressing`)와 `get_issue`(본문 포함)** — Chosen: 진행 중 이슈를 가져가는 목표에 충분하다.
- **상태 변경 같은 쓰기 tool** — Rejected: 이번 범위에서 뺀다. 필요하면 `TrackerStore`의 갱신 메서드를 거치는 방식으로 따로 정한다.

## Open questions

- 없음. SDK와 직접 구현은 프로토타입으로 정했다([PLAN.md](./PLAN.md) Appendix A). 포트를 열지 못하면 Notice로 알리고, 쓰기 tool은 이번 범위에서 빼기로 사용자와 합의했다. MCP 서버 이름은 `minutiae`로 정했다.
