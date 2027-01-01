# Minutiae

Obsidian에서 할 일, 회의, 결정, 사람을 노트로 관리하는 플러그인 모음. 필요한 플러그인만 골라 켤 수 있다. 데이터는 모두 볼트의 `minutiae/` 폴더에 마크다운으로 저장된다.

| 플러그인              | 하는 일                                          | 함께 켜야 하는 것                |
| :-------------------- | :----------------------------------------------- | :------------------------------- |
| **Minutiae Tracker**  | 이니셔티브·프로젝트·이슈를 칸반과 리스트로 관리  | 사이드바를 쓰려면 Explorer       |
| **Minutiae Atlas**    | 회의·결정·사람·팀 등을 타입별 화면으로 보고 연결 | 사이드바를 쓰려면 Explorer       |
| **Minutiae Explorer** | 폴더·파일·최근 문서를 나눠 보여주는 탐색기       | 코어 플러그인 `파일`(Files)      |
| **Minutiae Search**   | `minutiae/` 노트를 ID·제목·본문으로 검색         | -                                |
| **Minutiae Pack**     | 코드 블록 선택, 타입 배지, 넓은 표               | -                                |
| **Minutiae Server**   | AI 에이전트와 셸에서 노트 읽고 쓰기 (데스크톱)   | 다루는 노트에 따라 Tracker·Atlas |

## 설치

[Bun](https://bun.sh)이 필요하다. 저장소에서 볼트 경로를 지정해 실행한다.

```bash
bun run deploy ~/my-vault
```

`설정 → 커뮤니티 플러그인`에서 쓸 플러그인을 켠다. 업데이트할 때도 같은 명령을 실행한다. Obsidian CLI를 켜 두고 볼트가 열려 있으면 켜진 플러그인이 자동으로 다시 로드되고, 아니면 Obsidian을 다시 시작한다. Minutiae 테마와 아래의 `minutiae` CLI도 함께 설치된다.

## 사용법

### Tracker

명령 `Open Minutiae Tracker`로 연다.

- 카드를 끌어 상태와 순서를 바꾼다. 가운데 클릭하면 다음 상태로 넘어간다.
- `+ Filter`로 좁힌 화면은 `Save as view`로 저장한다.
- 위쪽 탭을 끌어 순서를 바꾼다. 고정한 탭은 항상 앞에 모인다.
- `Display`에서 숨길 상태와 프로젝트별 묶기를 고른다.

| 키                              | 동작                                 |
| :------------------------------ | :----------------------------------- |
| `C` / `Shift+P` / `Shift+I`     | 이슈 / 프로젝트 / 이니셔티브 만들기  |
| `Shift+V`                       | 뷰 만들기                            |
| `V`                             | 칸반 ↔ 리스트                        |
| `/` / `F` / `D`                 | 검색 / 필터 / Display                |
| `H` `J` `K` `L`                 | 카드·행 이동                         |
| `Enter` / `E` / `O` / `S` / `P` | 열기 / 편집 / 노트 / 상태 / 우선순위 |
| `Cmd/Ctrl+1`~`8` / `9`          | N번째 탭 / 마지막 탭                 |
| `?`                             | 전체 단축키 보기                     |

### Atlas

왼쪽 리본 아이콘이나 명령 `Open Atlas`로 연다. Home에서 객체를 검색하고 만들며, 검토할 결정과 열린 액션 아이템을 확인한다.

- 사이드바 왼쪽 끝에서 뷰를 고른다. `기본`은 즐겨찾기·최근 연 객체·타입 목록, `Team`은 팀별 이니셔티브와 최근 기록, `Initiative`는 고른 이니셔티브의 노트·회의·결정을 보여준다.
- 뷰마다 `Open Atlas Sidebar: Team` 같은 명령이 있다. `설정 → 단축키`에서 원하는 키를 지정한다.
- 객체에 마우스를 올리면 나오는 별이나 즐겨찾기 옆 `+`로 즐겨찾기에 넣는다. 즐겨찾기는 볼트를 동기화하는 기기끼리 같다.
- `New decision`, `New meeting` 같은 명령으로 객체를 만든다. 노트를 편집하던 중이면 커서 위치에 링크도 넣는다.
- 노트에서 `@`를 입력하면 객체를 찾아 링크한다.
- `related` 같은 연결 칸, `@` 목록, Tracker의 `Related` 칸은 최근에 연 것부터 20개를 보여준다. `#`을 입력하면 타입을 먼저 골라 그 안에서 검색한다. Tracker의 `Project`·`Labels` 목록과 객체 선택 창도 20개까지 보여주며, 즐겨찾기 추가 창도 `#`을 받는다.
- `Set object type`은 기존 노트를 객체로 바꾼다.
- `Memos`는 짧은 스티커 메모다. 메모는 항상 창으로 열리고 창을 닫으면 저장된다. 색은 그 창에서 바꾸고 `[[`로 링크를 넣는다. 보드에서는 빈 곳을 더블클릭해 만들고, 끌어서 옮기고, 휠로 확대·축소한다. `그리드`로 바꿀 수 있으며 모바일은 항상 그리드다.
- `Log`는 AI나 CLI가 쓴 작업 로그를 시간순으로 보여준다. 최신 로그가 맨 아래에 있고 화면도 거기서 열린다. 최근 10일보다 오래된 문서는 접혀 있으며 눌러서 펼친다. 직접 쓰려면 맨 아래 `+ 새 로그`나 명령 `New log`로 제목과 내용만 적는다. 날짜와 시간은 자동으로 들어간다.
- `Cmd/Ctrl`+클릭하면 새 탭으로 연다. `Cmd/Ctrl+[` `]`로 뒤로·앞으로 가고 `Cmd/Ctrl+Shift+[` `]`로 탭을 바꾼다. `Cmd/Ctrl+1`~`8`은 그 순서의 탭, `Cmd/Ctrl+9`는 마지막 탭으로 간다. 탭을 끌면 순서가 바뀐다.

### Explorer

왼쪽 사이드바에 탭으로 추가된다. 닫았다면 명령 `Minutiae Explorer: Open`으로 다시 연다. 위쪽 `Files` · `Atlas` · `Tracker` 버튼으로 사이드바를 바꾸며, Atlas나 Tracker 화면으로 가면 자동으로 바뀐다. 현재 파일을 따라가지 않게 하려면 설정에서 `Follow active file`을 끈다.

### Search

명령 `Open search`로 연다. 기본 단축키가 없으므로 `설정 → 단축키`에서 지정한다.

- 단어를 여러 개 쓰면 모두 들어 있는 노트만 나온다.
- `Tab`이나 `#이슈`처럼 입력해 타입으로 좁힌다.
- `Enter`로 열고 `Cmd/Ctrl+Enter`로 새 탭에 연다.
- `secrets/` 폴더의 노트도 검색된다.

### Pack

- 코드 블록에서 `Cmd/Ctrl+A`를 누를 때마다 내용, 블록 전체, 문서 전체 순으로 선택이 넓어진다.
- frontmatter의 `type` 값을 탐색기·검색·빠른 전환기에 배지로 표시한다.
- 본문보다 넓은 표를 넓게 보여준다. `읽기 쉬운 줄 길이`가 켜져 있을 때 적용되며 설정의 `Wide tables`에서 끌 수 있다.

## AI 에이전트와 CLI

Minutiae Server를 켜면 Obsidian이 열려 있는 동안 AI 에이전트와 셸에서 노트를 읽고 쓸 수 있다. team·initiative·project·issue는 Tracker가, decision·meeting·note·memo·log·tool·person은 Atlas가 켜져 있어야 한다.

### MCP

`설정 → Minutiae Server → Copy token`으로 토큰을 복사해 MCP 클라이언트에 등록한다. 클라이언트에 이미 있는 토큰을 계속 쓰려면 `Use an existing token`에 붙여 넣는다.

```json
{
  "mcpServers": {
    "minutiae": {
      "type": "http",
      "url": "http://127.0.0.1:44000/mcp",
      "headers": { "Authorization": "Bearer <토큰>" }
    }
  }
}
```

토큰은 이 설정 파일과 볼트의 `.obsidian/plugins/minutiae-server/data.json`에 평문으로 저장된다. 두 파일을 공개 저장소에 올리지 않는다. 볼트를 여러 개 동시에 열면 볼트마다 다른 포트를 설정한다.

### CLI

```bash
minutiae list issue --status todo
minutiae get issue ISS-12
minutiae create issue title="로그인 수정" project=PRJ-12
minutiae update issue ISS-12 status=done
minutiae log title="배포 스크립트 수정" body="두 볼트에 복사하도록 바꿈"
minutiae create memo body="회의실 예약은 금요일 오전에"
minutiae help create   # 타입별 필드와 허용 값
```

볼트를 여러 개 열었으면 `--vault <이름 또는 경로>`로 고른다.
