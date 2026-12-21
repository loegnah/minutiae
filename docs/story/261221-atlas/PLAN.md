# Atlas 객체 기반 노트 플러그인 `minutiae-atlas` 추가

- **Goal**: 새 플러그인 `minutiae-atlas`(`apps/atlas`)가 `minutiae/object/<type>/`의 노트를 타입이 있는 객체로 다룬다. 사용자는 객체 페이지 위쪽 헤더에서 접두사 없는 이름으로 속성을 편집하고 아래쪽에서 이 객체를 가리키는 객체를 타입별로 본다. 편집 중에는 `/`로 새 객체를 만들고 `@`로 기존 객체를 링크한다. 트래커는 id 없이 파일 경로로 노트를 구분하고 트래커와 Atlas는 같은 규칙(`minutiae/object/<type>/<제목>.md`)으로 노트를 만든다. 관계 값은 wikilink로 통일한다.
- **Success criteria**:
  - 트래커 노트에 `mnt_id`와 `mnt_title`이 없고 파일 이름이 제목이다. 트래커는 관계 키(`mnt_area`, `mnt_initiative`, `mnt_project`)를 wikilink로 저장한다. 볼트의 기존 노트도 이 형식으로 바뀌고 Obsidian 백링크로 project 노트를 가리키는 issue 노트를 찾을 수 있다.
  - 트래커 보드, 모달, 탭, 드래그 앤 드롭과 MCP 도구(경로로 조회)가 id 없이 동작한다.
  - `bun run build`가 `dist/minutiae-atlas/`를 만들고 `bun run lint`, `bun run typecheck`, `bun test`가 통과한다.
  - Atlas를 켜면 `minutiae/object/{initiative,project,issue}/object.json`의 `usedBy`에 `atlas`가 추가되고 `tracker`는 남는다.
  - 타입 폴더와 `mnt_object`가 맞는 노트를 열면 에디터 위에 타입과 속성 헤더가 보인다. 헤더에서 값을 바꾸면 frontmatter의 `mnt_*` 값이 바뀐다. 폴더나 `mnt_object`가 맞지 않는 노트에는 헤더가 없다.
  - 객체 페이지 아래에 이 객체를 가리키는 노트가 타입별로 묶여 나온다. frontmatter 링크와 본문 링크를 모두 센다.
  - 편집 중 `/` 메뉴의 새 객체 명령이 타입 폴더에 파일을 만들고 커서 위치에 링크를 넣는다. Atlas에서 만든 initiative, project, issue가 트래커 보드에 나온다.
  - `@`를 입력하면 객체 목록이 타입과 함께 뜨고 고르면 링크가 들어간다.
  - 타입 지정 명령이 일반 노트를 타입 폴더로 옮기고 `mnt_object`를 넣는다. 그 노트를 가리키던 링크는 계속 열린다.
  - Atlas를 켠 뒤에도 트래커 보드, 모달, 드래그 앤 드롭이 그대로 동작한다.
- **Out of scope**: Bases 컬렉션 뷰(`registerBasesView`), 커스텀 타입, Obsidian 코어 Templates 연동(공개 API 없음), Atlas 헤더에서 트래커 필드 편집, area를 Atlas에서 만들기, `secrets/` 별도 처리, 블록 단위 객체, MCP 노출, 모바일 화면 확인.
- **Phase order & dependencies**: Phase 1 (트래커 id 제거, 관계 wikilink, 볼트 마이그레이션) -> Phase 2 (Atlas 뼈대, 타입 스키마, 객체 인덱스) -> Phase 3 (객체 페이지 헤더) -> Phase 4 (연결된 객체 영역) -> Phase 5 (`/` 생성과 타입 지정) -> Phase 6 (`@` 링크) -> Phase 7 (문서).

목표 구조:

```text
packages/shared/src/frontmatterKeys.ts   공용 키 (mnt_object, mnt_created, mnt_description, mnt_color, mnt_related)
packages/shared/src/objectFolders.ts     타입 폴더 경로, object.json 읽기·쓰기
apps/atlas/
  manifest.json                          id minutiae-atlas, isDesktopOnly false
  styles.css
  src/main.ts                            Plugin 수명주기, 명령, 이벤트 등록
  src/schema.ts                          타입 스키마 (필드 키, 값 종류, 링크 대상)
  src/objectIndex.ts                     타입 폴더 + mnt_object로 객체 목록 유지
  src/objectPage.ts                      객체 페이지 헤더와 연결된 객체 영역
  src/fieldEditors.ts                    값 종류별 입력 UI
  src/create.ts                          새 객체 만들기, 타입 지정
  src/linkSuggest.ts                     @ EditorSuggest
  test/
```

## Phase 1: 트래커 id 제거와 관계 wikilink

- **Depends on**: None
- **Files**:
  - [ ] Edit `apps/tracker/src/model.ts`
  - [ ] Edit `apps/tracker/src/store.ts`
  - [ ] Edit `apps/tracker/src/query.ts`
  - [ ] Edit `apps/tracker/src/workspace.ts`
  - [ ] Edit `apps/tracker/src/tabs.ts`
  - [ ] Edit `apps/tracker/src/modal.ts`
  - [ ] Edit `apps/tracker/src/settings.ts`
  - [ ] Edit `apps/tracker/src/main.ts`
  - [ ] Edit `apps/tracker/src/api.ts`
  - [ ] Edit `apps/tracker/src/entityFields.ts`
  - [ ] Edit `apps/tracker/src/objectMigration.ts`
  - [ ] Edit `packages/shared/src/trackerApi.ts`
  - [ ] Edit `apps/mcp/src/tools.ts`
  - [ ] Edit 위 파일의 테스트(`apps/tracker/test/*`, `apps/mcp/test/*`)와 그 밖에 id를 키로 쓰는 `apps/tracker/src` 파일
- **Changes**:
  - [ ] 트래커가 노트를 구분하는 키를 id에서 볼트 경로(`filePath`)로 바꾼다. 보드 그룹 키(`workspace.ts:216`), 탭 기록(`tabs.ts`의 `initiativeId`, `projectId`), 필터 값, DnD 대상이 경로를 쓴다. 파일 이름이 바뀌면(vault `rename`) 저장된 탭 기록과 필터의 경로를 새 경로로 바꾼다.
  - [ ] `nextEntityId`, `buildEntityFileName`, `inferIdAndTitle`, `issuePrefix` 설정, `mnt_id`, `mnt_title`을 지운다. 제목은 파일 이름이다. 새 노트는 `minutiae/object/<type>/<제목>.md`에 만들고 같은 이름이 있으면 기존 `allocateUniquePath`처럼 겹치지 않는 이름을 고른다. 모달에서 제목을 바꾸면 `app.fileManager.renameFile`로 파일 이름을 바꾼다.
  - [ ] 관계를 쓰는 곳(`store.ts:663`, `store.ts:808`, `store.ts:1006`과 같은 함수의 갱신 경로)이 `"[[<linktext>]]"`를 쓴다. linktext는 vault adapter가 `app.metadataCache.fileToLinktext`로 만든다. 읽기는 `normalizeEntityRef`와 `matchesEntityRef`가 그대로 맡는다.
  - [ ] `TrackerApi`를 `version: 3`으로 올리고 `id` 대신 `path`로 조회·수정·삭제한다. link 필드 값도 대상 노트의 경로다. MCP 도구(`tools.ts`의 `get`, `update`, `delete`)의 `id` 인자를 `path`로 바꾼다.
  - [ ] 일회용 마이그레이션 명령 `migrate-remove-ids`를 만든다(키와 폴더를 옮긴 이전 명령은 볼트 이전 뒤 지웠다). Obsidian 안에서 실행해야 다른 노트의 링크가 함께 고쳐지므로 `app.fileManager.renameFile`을 쓴다. 볼트 적용과 확인이 끝나면 명령과 코드를 지운다.
    - 파일 이름에서 id 접두사만 뺀다(`PRJ-2 Trader 유지보수.md` → `Trader 유지보수.md`). 제목은 파일 이름이 되므로 `mnt_title`과 다르던 노트 18개는 보이는 제목이 바뀐다(예: `유지보수` → `Trader 유지보수`).
    - 관계 값이 맨 id이면 그 id의 노트로 가는 wikilink로 바꾼다. 대상을 찾지 못한 값은 그대로 두고 충돌로 센다.
    - `mnt_id`와 `mnt_title`을 지운다.
    - `data.json`의 탭 기록에 남은 id(예: `"projectId": "PRJ-13"`)를 경로로 바꾸고 찾지 못한 항목은 기록에서 뺀다.
    - 두 번 실행해도 결과가 같다.
- **Verification gate**:
  - [ ] Static & unit check: `bun run lint && bun run typecheck && bun test`
  - [ ] Real-surface check: 볼트 `minutiae/object/`와 `.obsidian/plugins/minutiae-tracker/data.json`을 백업한다. 새 트래커를 배포하고 `obsidian command id=minutiae-tracker:migrate-remove-ids`로 마이그레이션을 실행한다. 노트 40개 모두 `mnt_id`와 `mnt_title`이 없고 파일 이름이 이전 파일 이름에서 id 접두사만 뺀 값인지 확인한다. `obsidian backlinks path="minutiae/object/project/minutiae UX UI 개선.md"`가 그 project의 issue를 돌려준다. 트래커 보드의 계층과 탭이 이전과 같고 MCP `list`·`get`이 경로로 동작한다.
- **You see**: issue 노트 파일 이름이 `이슈 기본 상태값 백로그로 변경.md`처럼 제목만 남고 frontmatter가 `mnt_project: "[[minutiae UX UI 개선]]"` 형태가 된다.
- **Notes**: None.

## Phase 2: Atlas 뼈대와 타입 스키마, 객체 인덱스

- **Depends on**: Phase 1
- **Files**:
  - [ ] Create `apps/atlas/manifest.json`
  - [ ] Create `apps/atlas/styles.css`
  - [ ] Create `apps/atlas/src/main.ts`
  - [ ] Create `apps/atlas/src/schema.ts`
  - [ ] Create `apps/atlas/src/objectIndex.ts`
  - [ ] Create `apps/atlas/test/schema.test.ts`
  - [ ] Create `apps/atlas/test/objectIndex.test.ts`
- **Changes**:
  - [ ] `manifest.json`: id `minutiae-atlas`, `isDesktopOnly: false`, `minAppVersion`은 트래커와 같은 `1.6.6`. `script/build.ts`의 `findApps`가 `manifest.json`이 있는 앱을 모두 빌드하므로 빌드 스크립트는 고치지 않는다.
  - [ ] `schema.ts`: 필드 종류 `text`, `number`, `date`, `checkbox`, `choice`, `link`(대상 타입, 단일 또는 다중)를 정의하고 아래 타입 스키마를 데이터로 둔다. 모든 Atlas 객체는 공용 키 `mnt_object`, `mnt_created`, `mnt_description`, `mnt_related`를 쓴다. 헤더에 보이는 이름은 키에서 `mnt_`를 뗀 값이다.

    | 타입                       | 필드 (키 → 값 종류)                                                                                                                                                                         |
    | :------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
    | decision                   | `mnt_status` → choice(proposed, accepted, superseded), `mnt_date` → date, `mnt_initiative` → link(initiative), `mnt_component` → link 다중(component), `mnt_superseded_by` → link(decision) |
    | meeting                    | `mnt_date` → date, `mnt_attendees` → link 다중(person), `mnt_initiative` → link(initiative)                                                                                                 |
    | note                       | `mnt_initiative` → link(initiative)                                                                                                                                                         |
    | person                     | `mnt_organization` → link(organization), `mnt_role` → text, `mnt_email` → text                                                                                                              |
    | organization               | 공용 키만                                                                                                                                                                                   |
    | component                  | `mnt_initiative` → link(initiative), `mnt_repo` → text, `mnt_stack` → text, `mnt_owner` → link(person), `mnt_depends_on` → link 다중(component)                                             |
    | initiative, project, issue | 공용 키는 편집하고 트래커 키(`mnt_status`, `mnt_priority` 등)는 읽기 전용으로 보여 준다                                                                                                     |

  - [ ] `objectIndex.ts`: `isInObjectTypeFolder`와 `mnt_object`가 둘 다 맞는 노트만 객체로 모은다. `metadataCache`의 `changed`, `deleted`와 vault `rename` 이벤트로 갱신한다.
  - [ ] `onload`에서 initiative, project, issue 폴더의 `object.json`에 `addObjectManifestUser`로 `atlas`를 더한다. Atlas 전용 타입 폴더와 `object.json`(`{"usedBy": ["atlas"]}`)은 그 타입 객체를 처음 만들 때 만든다.
- **Verification gate**:
  - [ ] Static & unit check: `bun run lint && bun run typecheck && bun test`
  - [ ] Real-surface check: `bun run build` 뒤 `dist/minutiae-atlas/`에 `main.js`, `manifest.json`, `styles.css`가 있다. 배포하고 Obsidian에서 Atlas를 켠 뒤 세 `object.json`이 `{"usedBy": ["tracker", "atlas"]}`이고 트래커 보드가 그대로 열린다.
- **You see**: `cat minutiae/object/issue/object.json`이 `tracker`와 `atlas`를 함께 보여 준다.
- **Notes**: None.

## Phase 3: 객체 페이지 헤더

- **Depends on**: Phase 2
- **Files**:
  - [ ] Create `apps/atlas/src/objectPage.ts`
  - [ ] Create `apps/atlas/src/fieldEditors.ts`
  - [ ] Edit `apps/atlas/src/main.ts`
  - [ ] Edit `apps/atlas/styles.css`
  - [ ] Create `apps/atlas/test/fieldEditors.test.ts`
- **Changes**:
  - [ ] 첫 단계로 헤더를 붙이는 두 방식을 scratch 플러그인으로 비교한다. 하나는 `MarkdownView`의 DOM에 요소를 삽입하는 방식이고 다른 하나는 `registerEditorExtension`의 CodeMirror 위젯이다. 라이브 프리뷰, 소스 모드, 읽기 모드에서 보이는지, 파일을 바꿔 열 때 다시 그려지는지, 스크롤과 함께 움직이는지로 고르고 결과를 Appendix A에 적는다.
  - [ ] 헤더는 타입 이름과 스키마의 필드를 보여 준다. 값 종류별 입력: text·number·date는 입력창, checkbox는 체크박스, choice는 드롭다운, link는 대상 타입 객체를 고르는 `AbstractInputSuggest`와 칩 목록이다. 값을 바꾸면 `app.fileManager.processFrontMatter`로 그 키만 쓴다.
  - [ ] 헤더가 보이는 노트에서는 Obsidian 속성 패널을 CSS 클래스로 숨긴다. 같은 값이 접두사가 붙은 키로 한 번 더 보이지 않게 하려는 것이다.
- **Verification gate**:
  - [ ] Static & unit check: `bun run lint && bun run typecheck && bun test` (값 종류별 입력 → frontmatter 변경 계산을 테스트한다)
  - [ ] Real-surface check: 볼트에 decision 테스트 객체를 만들어 열고 Status를 accepted로 바꾸면 파일의 `mnt_status`가 `accepted`가 된다. 같은 내용을 `minutiae/object/note/`로 옮긴 노트(`mnt_object: decision`)에는 헤더가 없다. 테스트 객체는 확인 뒤 지운다.
- **You see**: 객체 노트 위쪽에 Status, Date, Initiative 같은 이름의 헤더가 보이고 속성 패널은 보이지 않는다.
- **Notes**: None.

## Phase 4: 연결된 객체 영역

- **Depends on**: Phase 3
- **Files**:
  - [ ] Edit `apps/atlas/src/objectPage.ts`
  - [ ] Create `apps/atlas/src/backlinks.ts`
  - [ ] Create `apps/atlas/test/backlinks.test.ts`
- **Changes**:
  - [ ] `metadataCache.resolvedLinks`에서 이 객체를 가리키는 노트를 모으고 객체 인덱스로 타입을 붙여 타입별로 묶는다. 객체가 아닌 노트는 마지막 묶음에 둔다. 각 항목은 어느 키로 연결됐는지(또는 본문 링크인지) 보여 준다.
  - [ ] Phase 3에서 고른 방식으로 객체 페이지 아래쪽에 붙이고 링크가 바뀌면(`metadataCache` `resolved`) 다시 그린다.
- **Verification gate**:
  - [ ] Static & unit check: `bun run lint && bun run typecheck && bun test`
  - [ ] Real-surface check: initiative `minutiae`를 열면 `mnt_initiative`로 연결된 project가 Project 묶음에 나온다(Phase 1의 wikilink). `resolvedLinks`가 frontmatter 링크를 포함하는지 이 확인으로 함께 검증한다.
- **You see**: `minutiae` 페이지 아래에 Project 묶음과 그 project 목록이 보인다.
- **Notes**: None.

## Phase 5: `/` 새 객체 명령과 타입 지정

- **Depends on**: Phase 2
- **Files**:
  - [ ] Create `apps/atlas/src/create.ts`
  - [ ] Edit `apps/atlas/src/main.ts`
  - [ ] Create `apps/atlas/test/create.test.ts`
- **Changes**:
  - [ ] area를 뺀 모든 타입(Atlas 전용 6개와 initiative, project, issue)마다 새 객체 명령(예: `New decision`)을 등록한다. 제목을 입력받아 `minutiae/object/<type>/<제목>.md`를 만들고 `mnt_object`, `mnt_created`를 쓴다. 트래커 필드의 기본값은 트래커가 읽을 때 정한다(예: 상태가 없으면 backlog). 편집 중에 실행하면 커서 위치에 링크를 넣고 편집 중이 아니면 새 파일을 연다. 같은 이름이 있으면 트래커와 같은 방식으로 겹치지 않는 이름을 고른다.
  - [ ] 타입 지정 명령: 객체가 아닌 현재 노트에 타입을 고르게 하고 `mnt_object`, `mnt_created`를 넣은 뒤 `app.fileManager.renameFile`로 타입 폴더에 옮긴다. 같은 이름이 있으면 바꾸지 않는다.
  - [ ] 타입 폴더와 `object.json`이 없으면 만들고 `usedBy`에 `atlas`를 넣는다.
- **Verification gate**:
  - [ ] Static & unit check: `bun run lint && bun run typecheck && bun test`
  - [ ] Real-surface check: 노트 편집 중 `/`를 입력하고 `New decision`을 고르면 `minutiae/object/decision/`에 파일이 생기고 커서 위치에 링크가 들어간다. `New issue`로 만든 이슈가 트래커 보드의 Backlog에 나온다. 이 확인으로 코어 Slash commands가 플러그인 명령을 보여 주는지도 검증한다. 일반 노트에 타입 지정을 실행하면 노트가 타입 폴더로 옮겨지고 그 노트를 가리키던 링크가 열린다. 테스트 파일은 확인 뒤 지운다.
- **You see**: `/` 메뉴에 `New decision`, `New meeting` 같은 명령이 보인다.
- **Notes**: None.

## Phase 6: `@` 객체 링크

- **Depends on**: Phase 2
- **Files**:
  - [ ] Create `apps/atlas/src/linkSuggest.ts`
  - [ ] Edit `apps/atlas/src/main.ts`
  - [ ] Create `apps/atlas/test/linkSuggest.test.ts`
- **Changes**:
  - [ ] `registerEditorSuggest`로 `@` 제안을 등록한다. 줄 처음이나 공백 뒤의 `@`에서만 뜬다(`a@b.com`에서는 뜨지 않는다). 객체 인덱스의 모든 객체(공용 타입 포함)를 제목으로 거르고 타입을 함께 보여 준다. 고르면 `@검색어`를 `[[linktext]]`로 바꾼다. 새 객체는 만들지 않는다.
- **Verification gate**:
  - [ ] Static & unit check: `bun run lint && bun run typecheck && bun test` (트리거 판정과 정렬을 테스트한다)
  - [ ] Real-surface check: 노트에서 `@minu`를 입력하면 `minutiae`가 initiative로 뜨고 고르면 `[[minutiae]]`가 들어간다. 이메일 주소를 입력할 때는 목록이 뜨지 않는다.
- **You see**: `@` 입력 뒤 객체 목록이 타입과 함께 보인다.
- **Notes**: None.

## Phase 7: 문서

- **Depends on**: Phase 4, Phase 5, Phase 6
- **Files**:
  - [ ] Edit `README.md`
  - [ ] Edit `docs/INDEX.md`
- **Changes**:
  - [ ] `README.md`에 Atlas 항목(타입, 폴더 규칙, `/`와 `@`, 타입 지정)을 더하고 트래커 항목의 frontmatter 설명(`README.md:15`의 `type: initiative | project | issue`)을 `mnt_object`, `minutiae/object/<type>/` 규칙, 제목 = 파일 이름으로 고친다. 이슈 번호 접두사 설정 설명이 있으면 지운다.
- **Verification gate**:
  - [ ] Static & unit check: `bun run lint`
  - [ ] Real-surface check: README에 적은 명령 이름과 키가 `apps/atlas/src`의 실제 이름과 같다(`grep`으로 대조).
- **You see**: README에 Atlas 항목이 있고 트래커 항목이 새 키를 설명한다.
- **Notes**: None.

## Appendix A. Prototype evidence

- 볼트에서 코어 Slash commands와 Templates가 켜져 있다(`/Users/hg/note/brain/.obsidian/core-plugins.json`). Templates 폴더는 `obsidian/template`이다(`.obsidian/templates.json`).
- `obsidian.d.ts`에 템플릿을 적용하는 공개 API가 없다(`grep -i template` 결과 없음). 그래서 Templates 연동은 범위에서 뺐다.
- `CachedMetadata.frontmatterLinks`(1.4.0, `obsidian.d.ts:1458`), `registerEditorSuggest`(`obsidian.d.ts:5034`), `AbstractInputSuggest`(`obsidian.d.ts:294`)가 있다.
- 볼트 노트 40개 중 18개는 `mnt_title`이 파일 이름(id 접두사 제외)과 다르다. project 두 개의 `mnt_title`이 `유지보수`로 같고 `/`가 든 제목이 3개 있다(`앞/뒤로가기 추가`, `UX/UI 업그레이드`, `Tracker UX/UI 개선`).
- 아직 확인하지 않은 것: 헤더를 붙이는 방식(Phase 3 첫 단계), `resolvedLinks`가 frontmatter 링크를 포함하는지(Phase 4 검증), 코어 Slash commands가 플러그인 명령을 보여 주는지(Phase 5 검증), 파일 이름 변경 때 frontmatter 링크가 갱신되는지(Phase 1, Phase 5 검증).

## Appendix B. Alternatives rejected

See [INTENT.md](./INTENT.md).

- **트래커 id(`ISS-12` 등) 유지** — id는 관계 저장, 내부 식별, 짧은 호칭에 쓰였다. 관계는 wikilink가, 내부 식별은 경로가 맡을 수 있고 id가 있으면 Atlas가 initiative·project·issue를 만들 때 번호 체계가 갈라진다. 짧은 호칭을 잃는 대신 두 플러그인의 생성 규칙이 하나가 된다.
- **id 대신 숨은 고유 값(UUID) 저장** — 경로로 충분하고 사람이 쓰지 않는 값이 frontmatter에 남는다.
- **새 파일 이름으로 `mnt_title` 사용** — 이름이 겹치는 project가 있고 파일 이름에 쓸 수 없는 `/`가 든 제목이 있다(Appendix A). 지금 파일 이름에서 id 접두사만 빼면 이미 겹치지 않고 파일 이름으로 쓸 수 있는 값이다.
- **Atlas 헤더에서 트래커 필드 편집** — 상태와 우선순위 선택지가 트래커 코드에 있다. MVP에서는 읽기 전용으로 보여 주고 편집은 트래커에서 한다.
- **`@`에서 새 객체 만들기** — 사용자가 생성은 `/`에 두기로 했다.

## Appendix C. Risks

- **Phase 1 볼트 마이그레이션**: 파일 40개 이름과 관계 값 수십 개를 바꾼다. Obsidian 안에서 `renameFile`로 실행해야 다른 노트의 `[[ISS-12 ...]]` 링크가 함께 바뀐다. 백업을 먼저 하고 대상을 찾지 못한 id와 이름 충돌은 바꾸지 않고 보고한다.
- **Phase 1 MCP 인자 변경**: `id`로 호출하던 에이전트 설정이나 습관은 `path`로 바꿔야 한다. 제목으로 이슈를 부르게 된다.
- **Phase 1 경로 기반 식별**: 파일 이름을 바꾸면 경로가 바뀐다. rename 이벤트를 놓치면 탭 기록과 필터가 끊긴다. 테스트에 rename 경우를 넣는다.
- **Phase 3 DOM 삽입 방식**: Obsidian 내부 DOM 구조에 기대면 업데이트나 다른 플러그인과 충돌할 수 있다. 프로토타입에서 CodeMirror 위젯과 비교해 고른다.
- **Phase 3 속성 패널 숨김**: 원래 키를 보려면 소스 모드를 써야 한다. 헤더에 없는 키(예: `tags`)는 헤더 아래에 그대로 보여 준다.
- **Phase 6 `@` 충돌**: 다른 플러그인이 `@` 제안을 쓰면 둘 다 뜰 수 있다. Real-surface 확인에서 본다.
