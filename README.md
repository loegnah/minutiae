# Minutiae

Obsidian 편의 기능(QoL) 모음. Bun 워크스페이스 모노레포에서 플러그인 6개와 공용 패키지 1개를 빌드한다.

## 플러그인

- **Minutiae Pack** (`apps/pack`, id `minutiae-pack`)
  - **코드 블록 단계별 전체 선택**: 코드 블록 내 `Cmd/Ctrl + A` 입력 시 `내용` → `블록 전체` → `문서 전체` 순으로 선택 확장.
  - **노트 타입 배지**: frontmatter `type` 값을 탐색기·검색·빠른 전환기에 배지로 표시.
  - **표 넓게 보기**: 본문 폭과 작은 표의 원래 너비·위치는 유지하고, 본문보다 넓은 표만 필요한 너비로 확장해 중앙에 표시. 패널보다 큰 표는 표 안에서 가로 스크롤. 읽기 모드와 라이브 프리뷰에서 지원하며, `설정 → Minutiae Pack → Wide tables`에서 즉시 켜거나 끌 수 있음(기본 켜짐). Obsidian의 `읽기 쉬운 줄 길이`가 켜져 있을 때 적용되며, 원본 마크다운은 변경하지 않음.
- **Minutiae Explorer** (`apps/explorer`, id `minutiae-explorer`)
  - **분할 탐색기 탭**: 왼쪽 사이드바의 별도 탭에서 위에는 폴더만, 가운데에는 선택한 폴더(또는 루트)의 파일만, 아래에는 최근 문서를 보여준다. Minutiae 객체 노트는 경로와 ID를 뺀 제목과 타입 뱃지로 표시한다. Obsidian 기본 파일 탐색기는 바꾸지 않는다. 탭은 처음 실행할 때 한 번 추가되고, 닫았다면 명령어 `Minutiae Explorer: Open`으로 다시 연다. 코어 플러그인 `파일`(Files)이 켜져 있어야 한다.
  - **Atlas·Tracker 사이드바**: Atlas와 Tracker의 사이드바를 같은 탭 안에 보여준다. Atlas나 Tracker 화면으로 가면 해당 사이드바로 바뀌고, 다른 노트로 가면 직전에 보던 왼쪽 탭이나 파일 목록으로 돌아간다. 탭 위쪽의 `Files` · `Atlas` · `Tracker` 버튼으로 직접 바꿀 수도 있다. 폰에서는 자동으로 열지 않는다.
  - **현재 파일 따라가기**: 활성 파일이 바뀌면 분할 탐색기 탭에서 그 파일을 보여준다. `설정 → Minutiae Explorer → Follow active file`에서 켜거나 끌 수 있음(기본 켜짐).
- **Minutiae Tracker** (`apps/tracker`, id `minutiae-tracker`)
  - **3계층 작업 관리**: `minutiae/object/<type>/`(team, initiative, project, issue)의 노트로 이니셔티브, 프로젝트, 이슈를 관리한다. 노트는 폴더와 `mnt_object`가 둘 다 맞을 때만 읽는다. 파일 이름 `<ID> <제목>.md`가 ID와 제목을 담고 ID 접두사는 각 타입 폴더 `object.json`의 `idPrefix`다. 관계 키(`mnt_team`, `mnt_initiative`, `mnt_project`)는 wikilink로 저장한다. 프로젝트와 이슈는 상위 미지정 상태도 허용한다.
  - **이슈·프로젝트 칸반·리스트 뷰 & Display**: 이슈(`backlog`, `todo`, `paused`, `progressing`, `done`, `canceled`)와 프로젝트(`planned`, `paused`, `progressing`, `ongoing`, `completed`, `canceled`) 모두 칸반(드래그앤드롭 상태 이동·순서 정렬)과 리스트 뷰를 제공한다. `Display` 팝오버와 컬럼 숨김 버튼으로 상태를 완전히 숨기거나 다시 표시할 수 있다. 이슈 칸반은 기본으로 각 컬럼 안의 이슈를 프로젝트 헤더 아래에 트리 형태로 묶어 보여 주며(그룹별 접기 지원), `Display → Group by project` 스위치로 끌 수 있다.
  - **Linear 스타일 필터 & 커스텀 뷰**: 속성별 `is` / `is not` 다중 필터 칩(`+ Filter`), `Save as view`, Tracker 사이드바의 `Views` 섹션에서 커스텀 뷰를 생성·편집·조회할 수 있다. 우클릭 컨텍스트 메뉴로 편집·상태/우선순위 변경·삭제를 바로 실행한다.
  - **공개 API**: 다른 플러그인은 `app.plugins.getPlugin("minutiae-tracker").api`로 team, initiative, project, issue를 읽고 쓴다. `secrets/` 폴더의 노트는 없는 것으로 다룬다. 계약 타입은 `@minutiae/shared/trackerApi`의 `TrackerApi`다.
  - **사이드바**: Issue·Project·Initiative·Team 화면, Views와 프로젝트 목록을 Minutiae Explorer 탭 안에 보여준다. Tracker 탭으로 가면 자동으로 열린다(폰, 그리고 왼쪽 사이드바를 접은 태블릿은 제외). Minutiae Explorer가 켜져 있어야 한다.
  - **전역 커맨드 및 뷰 내부 키보드 단축키**: 트래커 열기·사이드바·이슈/프로젝트/이니셔티브/Team/뷰 생성·스코프 이동 커맨드는 기본 전역 단축키 없이 등록되며 `설정 → 단축키`에서 원하는 키를 자유롭게 지정할 수 있다. 트래커 뷰 내부에서는 `C`/`Shift+P`/`Shift+I`/`Shift+V`(생성), `V`(칸반↔리스트), `/`(검색), `F`(필터), `D`(Display), `1`~`3`(스코프 이동), `J`/`K`/`H`/`L`(카드·행 탐색), `Enter`/`E`/`O`/`S`/`P`(열기·편집·노트·상태·우선순위), `?`(단축키 안내)를 지원한다.
  - **가운데 클릭으로 다음 상태**: 보드의 카드나 리스트 행을 마우스 가운데 버튼으로 클릭하면 다음 상태로 넘어간다. 이슈는 `backlog → todo → progressing → done`, 프로젝트는 `planned → progressing → completed`, 이니셔티브는 `planned → active → completed` 순서다. `paused`는 `progressing`으로 돌아가고, `ongoing` 프로젝트는 `completed`로 넘어간다. 완료·취소 상태는 바뀌지 않는다.

- **Minutiae Atlas** (`apps/atlas`, id `minutiae-atlas`)
  - **타입이 있는 객체**: `minutiae/object/<type>/`의 노트를 객체로 다룬다. 타입은 Records(note, meeting, decision), Work(initiative, project, issue), Directory(person, team, tool)로 묶는다. tool은 서비스·라이브러리·프레임워크를 기억해 두는 노트로, 설명에 무엇인지, 본문에 언제 썼는지 적는다. team, initiative, project, issue는 트래커와 같은 노트를 쓴다. 파일 이름과 `object.json` 규칙은 트래커와 같다.
  - **타입별 화면**: 객체를 열면 에디터 위아래에 그 타입의 화면이 붙는다. decision, meeting, note, tool, issue는 본문이 중심이고(decision 대체 사슬, meeting 액션 아이템과 이전·다음 미팅) 나머지는 연결이 중심이며 본문은 접힌 메모다(initiative의 project 진행률, person의 미팅 이력). 속성 이름은 `mnt_`를 뗀 값으로 보이고 트래커 필드는 읽기 전용이다.
  - **내부 탭**: 트래커처럼 Atlas 화면 안에 탭 바가 있다. 사이드바 항목, Home의 타입 칸, `◎ Atlas`, 객체 화면의 타입 이름을 그냥 누르면 현재 탭에서 이동하고 `Cmd/Ctrl`+클릭하면 새 탭으로 연다(사이드바는 가운데 클릭도 된다). 같은 화면이 이미 열려 있으면 그 탭으로 간다. 탭마다 이동 기록이 따로 있어 `‹` `›` 버튼, `Cmd/Ctrl+[` `Cmd/Ctrl+]`, `Esc`(뒤로)로 오간다. `[` `]`나 `Cmd/Ctrl+Shift+[` `]`로 탭을 바꾸고 `Cmd/Ctrl+W`나 가운데 클릭으로 닫는다. 우클릭 메뉴로 고정하거나 다른 탭을 닫는다. 탭, 기록, 고정은 Obsidian을 다시 시작해도 남는다. 목록에서 객체를 누르면 같은 자리에서 노트가 열리고 노트 위에도 탭 바가 보인다. 노트에서는 글자 입력과 겹치는 `[` `]` `Esc`를 쓰지 않고 `Cmd/Ctrl` 조합만 쓴다. Atlas 밖에서 연 노트에는 탭 바가 없다.
  - **Atlas 화면(홈과 타입 인덱스)과 사이드바**: 왼쪽 리본 아이콘이나 명령 `Open Atlas`로 Atlas를 연다. 이미 열려 있으면 그 화면으로 간다. Minutiae Explorer 탭 안의 Atlas 사이드바(Home, Records·Work·Directory로 묶은 타입 목록)는 왼쪽 사이드바가 열려 있을 때 Atlas 탭이나 Atlas가 지원하는 9개 타입 객체 노트로 포커스가 가면 자동으로 표시되고, 그 외 노트로 가면 직전에 보던 왼쪽 탭(없으면 Explorer의 파일 목록)으로 돌아간다. 명령 `Open Atlas Sidebar`로 직접 열 수도 있다. 사이드바를 보려면 Minutiae Explorer가 켜져 있어야 한다. 타입 인덱스 제목 표시줄의 `◎ Atlas`를 누르면 Home으로 돌아간다. Home은 전체 객체 검색(ID, 제목), 빠른 만들기, 타입별 칸, 최근 수정, 검토 대기 decision, 열린 액션 아이템을 보인다. 타입 인덱스는 타입마다 모양이 다르다(decision 기록표, meeting 일정표, note 최근 수정 목록, issue 표와 트래커 입구, initiative·team·tool 카드, project initiative별 표, person 팀별 갤러리). 검색과 필터 칩으로 좁히고 `+ New`로 만든다. 객체 화면 제목 표시줄의 타입 이름을 누르면 그 타입의 인덱스가 열린다.
  - **만들기와 링크**: 명령 `New decision` 등으로 객체를 만들고 편집 중이면 커서 위치에 `[[<ID> <제목>|<제목>]]`을 넣는다. 화면의 버튼으로 관계를 미리 채운 객체(대체 결정, 다음 미팅 등)를 만든다. `@`를 입력하면 객체를 ID나 제목으로 찾아 링크한다. `Set object type`은 노트를 새 ID와 함께 타입 폴더로 옮긴다.
  - **공개 API**: 다른 플러그인은 `app.plugins.getPlugin("minutiae-atlas").api`로 Atlas 전용 타입(decision, meeting, note, tool, person)을 읽고 쓴다. 볼트 색인이 끝나기 전에는 `null`이다. `secrets/` 폴더의 노트는 없는 것으로 다룬다. 계약 타입은 `@minutiae/shared/atlasApi`의 `AtlasApi`다.

- **Minutiae Search** (`apps/search`, id `minutiae-search`)
  - **검색 모달**: 명령 `Open search`로 연다. 기본 단축키는 없으며 `설정 → 단축키`에서 지정한다. `minutiae/` 폴더의 노트만 `secrets/`까지 포함해 ID, 제목, 상위 항목 이름, 설명, 본문에서 찾고, 결과마다 타입과 상위 항목을 보여준다. 단어를 여러 개 쓰면 모두 들어 있는 노트만 나온다(`유지보수 otr`). 제목은 한글을 입력하는 도중에도 맞춰 보고, 결과가 하나도 없을 때만 제목의 오타를 허용한다. `Enter`로 열고 `Cmd/Ctrl+Enter`로 새 탭에 연다. Atlas 화면에서 열면 Atlas 탭에서 열린다.
  - **타입으로 좁히기**: `Tab`이나 `#`으로 타입 목록을 열고 `#is`, `#이슈`처럼 이름을 이어 쳐 좁힌다. `Enter`나 `Tab`으로 고르고, 빈 칸에서 `Backspace`나 `Shift+Tab`으로 해제한다.
  - **추천**: 같은 검색어로 자주 고른 노트를 위로 올리고, 검색어가 없으면 자주 고르거나 최근에 연 노트를 보여준다. 선택 기록은 2주마다 절반으로 약해지며 기기마다 따로 저장된다.

- **Minutiae Server** (`apps/server`, id `minutiae-server`, 데스크톱 전용)
  - **로컬 MCP 서버**: Obsidian이 켜져 있는 동안 `http://127.0.0.1:44000/mcp`에서 Streamable HTTP MCP 서버를 연다. 모바일에서는 로드되지 않는다.
  - **tool**: `list`, `get`, `create`, `update`, `delete`가 `type`을 받아 노트를 읽고 쓴다. team, initiative, project, issue는 Minutiae Tracker가, decision, meeting, note, tool, person은 Minutiae Atlas가 처리하므로 해당 플러그인이 켜져 있어야 한다. 이슈 `list`는 기본으로 `progressing`만 돌려주고 노트 본문은 `get`에 들어 있다. Atlas 타입의 `get`은 그 노트를 가리키는 노트도 `linkedFrom`으로 돌려준다. 응답의 `filePath`는 볼트 기준 경로, `absolutePath`는 디스크의 노트 경로다.
  - **설정**: `설정 → Minutiae Server`에서 서버 상태를 보고, 포트를 바꾸고(1024-65535), 접근 토큰을 복사하거나 다시 만든다. 포트를 열지 못하면 Notice로 알린다.

## MCP 클라이언트 등록

`설정 → Minutiae Server → Copy token`으로 토큰을 복사해 클라이언트 설정의 `Authorization` 헤더에 넣는다. OMP 예시:

```json
{
  "$schema": "https://raw.githubusercontent.com/can1357/oh-my-pi/main/packages/coding-agent/src/config/mcp-schema.json",
  "mcpServers": {
    "minutiae": {
      "type": "http",
      "url": "http://127.0.0.1:44000/mcp",
      "headers": { "Authorization": "Bearer <토큰>" }
    }
  }
}
```

토큰은 볼트의 `.obsidian/plugins/minutiae-server/data.json`에 저장되어 Obsidian을 다시 시작하거나 다시 배포해도 유지된다. 볼트를 git으로 동기화하면 다른 PC에서도 같은 토큰을 쓴다. 클라이언트 설정에는 토큰이 평문으로 들어가므로 그 파일을 공개 저장소에 커밋하지 않는다.

서버는 `127.0.0.1`에서만 받고, 토큰이 틀리면 `401`, `Origin` 헤더가 있는 요청(브라우저 페이지)은 `403`으로 거부한다. 볼트를 여러 개 동시에 열면 볼트마다 다른 포트를 설정한다.

## CLI (`minutiae`)

MCP를 쓸 수 없는 에이전트나 셸에서 트래커 노트와 Atlas 객체를 읽고 쓴다. Minutiae Server를 호출하므로 Obsidian이 켜져 있어야 한다.

```bash
# 설치: 실행 파일은 ~/.local/bin/minutiae, 에이전트 스킬은 ~/.agents/skills/minutiae
bun run setup

minutiae list issue --status todo
minutiae get issue ISS-12
minutiae create issue title="로그인 수정" project=PRJ-12 body=@body.md
minutiae update issue ISS-12 status=done labels:='["ui"]'
minutiae create meeting title="주간 회의" date=2026-12-22T10:30 attendees:='["PER-1"]'
minutiae help create   # 타입별 필드와 허용 값
```

Minutiae Server는 켜져 있는 동안 `~/Library/Application Support/minutiae/servers/`(macOS 외에는 `~/.minutiae/servers/`)에 볼트 경로, 포트, 토큰, pid를 적은 파일을 두고(권한 600), CLI는 이 파일로 서버를 찾는다. 볼트를 여러 개 열었으면 `--vault <이름 또는 경로>`로 고른다.

실행 파일은 `bun compile --trim`으로 만들며 저장소와 Bun 없이 동작한다. 개발 중에는 `bun run cli list issue`처럼 빌드 없이 소스를 바로 실행한다. 이때도 열려 있는 실제 볼트에 접속한다.

## 구조

```text
apps/pack/         Minutiae Pack 플러그인 (manifest.json · src/ · styles.css · test/)
apps/explorer/     Minutiae Explorer 플러그인 (manifest.json · src/ · styles.css · test/)
apps/tracker/      Minutiae Tracker 플러그인 (manifest.json · src/ · styles.css · test/)
apps/atlas/        Minutiae Atlas 플러그인 (manifest.json · src/ · styles.css · test/)
apps/search/       Minutiae Search 플러그인 (manifest.json · src/ · styles.css · test/)
apps/server/       Minutiae Server 플러그인 (manifest.json · src/ · styles.css · test/)
apps/cli/          minutiae CLI와 에이전트 스킬 (플러그인이 아니라 실행 파일로 컴파일됨)
packages/shared/   @minutiae/shared — 설정 로드·토글 공용 헬퍼, 트래커·Atlas API 계약과 필드 검증, 뷰 내부 탭(모델·탭 바·단축키·CSS) (빌드 때 각 main.js와 styles.css에 번들됨)
theme/             Minutiae 테마
script/            build · deploy · setup
dist/<id>/         빌드 결과물 (플러그인마다 main.js · manifest.json · styles.css)
dist/minutiae      CLI 실행 파일
```

## 새 플러그인 추가

1. `apps/<dir>/manifest.json`에 새 id로 매니페스트를 쓴다.
2. `apps/<dir>/src/main.ts`(필요하면 `settings.ts`, 기능 모듈)를 쓴다. 공용 코드는 `@minutiae/shared`에서 import한다. 공용 CSS는 `styles.css` 맨 위에 `@import "@minutiae/shared/<이름>.css";`로 쓰면 빌드가 그 자리에 넣는다.
3. `apps/<dir>/styles.css`와 `apps/<dir>/test/`를 추가한다.
4. Node 내장 모듈(`node:http` 등)을 쓰는 플러그인은 매니페스트에 `"isDesktopOnly": true`를 둔다. `script/build.ts`는 이 값이 `true`인 앱만 `target: "node"`로 빌드한다. 나머지는 `target: "browser"`로 빌드되어 내장 모듈이 브라우저 polyfill로 바뀐다.
5. `bun run build`로 `dist/<id>/`에 `main.js`, `manifest.json`, `styles.css`가 생기는지 확인한다.

## 개발 및 테스트

```bash
# 단위 테스트
bun test

# 타입 검사
bun run typecheck

# 빌드 (Watch)
bun run dev

# 프로덕션 빌드
bun run build
```

### 보관함(Vault) 연동

빌드한 뒤 플러그인과 테마(`theme/`)를 볼트로 복사하고, CLI와 스킬도 다시 설치:

```bash
# 기본 볼트로 배포 (처음 한 번만 볼트 경로를 묻고 .deploy.json에 저장)
bun run deploy

# 일회성 볼트 지정 배포
bun run deploy work
bun run deploy ~/custom/vault
```
