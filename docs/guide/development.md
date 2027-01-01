# Minutiae 개발

Minutiae 저장소에서 플러그인, CLI, 공용 패키지를 고치거나 새 플러그인을 추가할 때 읽는다.

## 구조

```text
apps/pack/         Minutiae Pack 플러그인 (manifest.json · src/ · styles.css · test/)
apps/explorer/     Minutiae Explorer 플러그인 (위와 같은 구성)
apps/tracker/      Minutiae Tracker 플러그인 (위와 같은 구성)
apps/atlas/        Minutiae Atlas 플러그인 (위와 같은 구성)
apps/search/       Minutiae Search 플러그인 (위와 같은 구성)
apps/server/       Minutiae Server 플러그인 (위와 같은 구성)
apps/cli/          minutiae CLI와 에이전트 스킬 (플러그인이 아니라 실행 파일로 컴파일됨)
packages/shared/   @minutiae/shared — 설정 로드·토글 공용 헬퍼, 트래커·Atlas API 계약과 필드 검증, 뷰 내부 탭(모델·탭 바·단축키·CSS) (빌드 때 각 main.js와 styles.css에 번들됨)
theme/             Minutiae 테마
script/            build · deploy · setup
dist/<id>/         빌드 결과물 (플러그인마다 main.js · manifest.json · styles.css)
dist/minutiae      CLI 실행 파일
```

## 명령

```bash
bun test             # 단위 테스트
bun run typecheck    # 타입 검사
bun run dev          # 빌드 (Watch)
bun run build        # 프로덕션 빌드
bun run cli list issue   # 빌드 없이 CLI 소스 실행 (열려 있는 실제 볼트에 접속)
bun run setup        # .deploy.json에 볼트 등록·설명 수정·삭제 (대화형)
bun run deploy       # 빌드 후 플러그인·테마·CLI·스킬·AGENTS.md 배포, 열린 볼트의 켜진 플러그인 리로드 (볼트 2개 이상이면 선택, --all로 전체 배포)
```

배포 대상 지정과 배포 후 확인은 [`deploy` 스킬](../../.agents/skills/deploy/SKILL.md)을 따른다. CLI 실행 파일은 `bun compile --trim`으로 만들며 저장소와 Bun 없이 동작한다.

## 새 플러그인 추가

1. `apps/<dir>/manifest.json`에 새 id로 매니페스트를 쓴다.
2. `apps/<dir>/src/main.ts`(필요하면 `settings.ts`, 기능 모듈)를 쓴다. 공용 코드는 `@minutiae/shared`에서 import한다. 공용 CSS는 `styles.css` 맨 위에 `@import "@minutiae/shared/<이름>.css";`로 쓰면 빌드가 그 자리에 넣는다.
3. `apps/<dir>/styles.css`와 `apps/<dir>/test/`를 추가한다.
4. Node 내장 모듈(`node:http` 등)을 쓰는 플러그인은 매니페스트에 `"isDesktopOnly": true`를 둔다. `script/build.ts`는 이 값이 `true`인 앱만 `target: "node"`로 빌드한다. 나머지는 `target: "browser"`로 빌드되어 내장 모듈이 브라우저 polyfill로 바뀐다.
5. `bun run build`로 `dist/<id>/`에 `main.js`, `manifest.json`, `styles.css`가 생기는지 확인한다.

## 노트 형식

Tracker와 Atlas는 `minutiae/object/<type>/`의 노트를 함께 쓴다. 폴더와 `mnt_object`가 둘 다 맞을 때만 읽는다. 파일 이름 `<ID> <제목>.md`가 ID와 제목을 담고 ID 접두사는 각 타입 폴더 `object.json`의 `idPrefix`다. 관계 키(`mnt_team`, `mnt_initiative`, `mnt_project`)는 wikilink로 저장한다.

- **log**: 한 문서에 여러 항목을 쌓는다. 항목은 `## YYYY-MM-DD HH:mm 소제목`과 그 아래 본문이다. 새 항목은 가장 최근 문서의 생성일부터 10일 안이면 그 문서 끝에 붙고, 아니면 새 문서가 생긴다. 다른 객체의 연결 목록과 선택 창에는 나오지 않는다.
- **memo**: 본문이 내용 전부이고 제목은 첫 줄에서 만든다. frontmatter에는 색(`mnt_color`)만 더한다. 보드 위치는 `minutiae/object/memo/board.json`에 `{"MEMO-1": [x, y]}` 형태로 저장한다.

## 플러그인 공개 API

| 플러그인 | 접근                                            | 타입                                             | 계약                                       |
| :------- | :---------------------------------------------- | :----------------------------------------------- | :----------------------------------------- |
| Tracker  | `app.plugins.getPlugin("minutiae-tracker").api` | team, initiative, project, issue                 | `@minutiae/shared/trackerApi` `TrackerApi` |
| Atlas    | `app.plugins.getPlugin("minutiae-atlas").api`   | decision, meeting, note, memo, log, tool, person | `@minutiae/shared/atlasApi` `AtlasApi`     |

두 API 모두 `secrets/` 폴더의 노트는 없는 것으로 다룬다. Atlas API는 볼트 색인이 끝나기 전에는 `null`이다. `log`의 `create`는 노트가 아니라 항목 하나를 추가하고 그 항목을 `entry`로 돌려준다. `log`의 제목 변경과 삭제는 거부한다. `log`의 `update`는 `get`이 준 `revision`을 함께 받아, 그 뒤 문서가 바뀌었으면 거부한다.

## Minutiae Server

- `http://127.0.0.1:44000/mcp`에서 Streamable HTTP MCP 서버를 연다. 토큰이 틀리면 `401`, `Origin` 헤더가 있는 요청(브라우저 페이지)은 `403`으로 거부한다.
- tool `list`, `get`, `create`, `update`, `delete`는 `type`을 받아 Tracker나 Atlas의 공개 API를 부른다. 이슈 `list`는 기본으로 `progressing`만 돌려주고 노트 본문은 `get`에 들어 있다. Atlas 타입의 `get`은 그 노트를 가리키는 노트도 `linkedFrom`으로 돌려준다. 응답의 `filePath`는 볼트 기준 경로, `absolutePath`는 디스크의 노트 경로다.
- 켜져 있는 동안 `~/Library/Application Support/minutiae/servers/`(macOS 외에는 `~/.minutiae/servers/`)에 볼트 경로, 포트, 토큰, pid를 적은 파일을 둔다(권한 600). CLI는 이 파일로 서버를 찾는다.
