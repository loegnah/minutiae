# Atlas 객체 기반 노트 플러그인 `minutiae-atlas` 추가

- **Goal**: 새 플러그인 `minutiae-atlas`(`apps/atlas`)가 `minutiae/object/<type>/`의 노트를 타입이 있는 객체로 다룬다. 사용자는 객체 페이지 위쪽 헤더에서 접두사 없는 이름으로 속성을 편집하고 아래쪽에서 이 객체를 가리키는 객체를 타입별로 본다. 편집 중에는 `/`로 새 객체를 만들고 `@`로 기존 객체를 링크한다. Atlas 객체도 트래커와 같은 규칙으로 ID를 가진다. 파일 이름은 `<ID> <제목>.md`이고 접두사는 타입 폴더 `object.json`의 `idPrefix`다. 화면에는 ID를 뗀 제목을 보이고 ID는 따로 보인다.
- **Success criteria**:
  - `bun run build`가 `dist/minutiae-atlas/`를 만들고 `bun run lint`, `bun run typecheck`, `bun test`가 통과한다.
  - Atlas를 켜면 `minutiae/object/{initiative,project,issue}/object.json`의 `usedBy`에 `atlas`가 추가되고 `tracker`와 `idPrefix`는 남는다.
  - 타입 폴더와 `mnt_object`가 맞는 노트를 열면 에디터 위에 타입, ID, 제목, 속성 헤더가 보인다. 헤더에서 값을 바꾸면 frontmatter의 `mnt_*` 값이 바뀌고 제목을 바꾸면 ID는 그대로 두고 파일 이름이 바뀐다. 폴더나 `mnt_object`가 맞지 않는 노트에는 헤더가 없다.
  - 객체 페이지 아래에 이 객체를 가리키는 노트가 타입별로 묶여 나온다. frontmatter 링크와 본문 링크를 모두 센다.
  - 편집 중 `/` 메뉴의 새 객체 명령이 타입 폴더에 `<ID> <제목>.md`를 만들고 커서 위치에 `[[<ID> <제목>|<제목>]]`을 넣는다. Atlas에서 만든 initiative, project, issue가 트래커 보드에 나오고 번호가 트래커가 만든 객체와 이어진다.
  - `@`를 입력하면 객체 목록이 ID, 제목, 타입과 함께 뜨고 고르면 `[[<ID> <제목>|<제목>]]`이 들어간다.
  - 타입 지정 명령이 일반 노트를 타입 폴더로 옮기고 새 ID를 붙이고 `mnt_object`를 넣는다. 객체에 실행하면 새 타입의 ID로 바꾸고 새 타입 폴더로 옮긴다. 그 노트를 가리키던 링크는 계속 열린다.
  - Atlas를 켠 뒤에도 트래커 보드, 모달, 드래그 앤 드롭이 그대로 동작한다.
- **Out of scope**: 트래커 ID 규칙과 볼트 마이그레이션(선행 스토리 [`261221-tracker-ids`](../261221-tracker-ids/)), Bases 컬렉션 뷰(`registerBasesView`), 커스텀 타입, Obsidian 코어 Templates 연동(공개 API 없음), Atlas 헤더에서 트래커 필드 편집, area를 Atlas에서 만들기, 트래커에서 Atlas 전용 타입 만들기, 탭 제목과 파일 탐색기에서 ID 숨기기, `secrets/` 별도 처리, 블록 단위 객체, Atlas 객체의 MCP 노출, 모바일 화면 확인.
- **Phase order & dependencies**: 선행 스토리 `261221-tracker-ids` 완료 -> Phase 1 (Atlas 뼈대, 타입 스키마, 객체 인덱스) -> Phase 2 (객체 페이지 헤더) -> Phase 3 (연결된 객체 영역) -> Phase 4 (`/` 생성과 타입 지정) -> Phase 5 (`@` 링크) -> Phase 6 (문서). 선행 스토리가 공용 ID 함수(`packages/shared/src/objectIds.ts`), `object.json`의 `idPrefix`, 트래커 관계 wikilink를 만든다.

목표 구조:

```text
packages/shared/src/frontmatterKeys.ts   공용 키 (mnt_object, mnt_created, mnt_description, mnt_color, mnt_related)
packages/shared/src/objectFolders.ts     타입 폴더 경로, object.json(usedBy, idPrefix) 읽기·쓰기
packages/shared/src/objectIds.ts         파일 이름 ↔ ID·제목, 다음 ID 계산 (선행 스토리)
apps/atlas/
  manifest.json                          id minutiae-atlas, isDesktopOnly false
  styles.css
  src/main.ts                            Plugin 수명주기, 명령, 이벤트 등록
  src/schema.ts                          타입 스키마 (필드 키, 값 종류, 링크 대상, Atlas 전용 타입 기본 접두사)
  src/objectIndex.ts                     타입 폴더 + mnt_object로 객체 목록 유지
  src/objectPage.ts                      객체 페이지 헤더와 연결된 객체 영역
  src/fieldEditors.ts                    값 종류별 입력 UI
  src/create.ts                          새 객체 만들기, 타입 지정
  src/linkSuggest.ts                     @ EditorSuggest
  test/
```

## Phase 1: Atlas 뼈대와 타입 스키마, 객체 인덱스

- **Depends on**: 선행 스토리 `261221-tracker-ids`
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
  - [ ] `schema.ts`: 필드 종류 `text`, `number`, `date`, `checkbox`, `choice`, `link`(대상 타입, 단일 또는 다중)를 정의하고 아래 타입 스키마를 데이터로 둔다. Atlas 전용 타입의 기본 접두사도 스키마에 둔다. 모든 Atlas 객체는 공용 키 `mnt_object`, `mnt_created`, `mnt_description`, `mnt_related`를 쓴다. 헤더에 보이는 이름은 키에서 `mnt_`를 뗀 값이다.

    | 타입                       | 기본 접두사   | 필드 (키 → 값 종류)                                                                                                                                                                         |
    | :------------------------- | :------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
    | decision                   | DEC           | `mnt_status` → choice(proposed, accepted, superseded), `mnt_date` → date, `mnt_initiative` → link(initiative), `mnt_component` → link 다중(component), `mnt_superseded_by` → link(decision) |
    | meeting                    | MTG           | `mnt_date` → date, `mnt_attendees` → link 다중(person), `mnt_initiative` → link(initiative)                                                                                                 |
    | note                       | NOTE          | `mnt_initiative` → link(initiative)                                                                                                                                                         |
    | person                     | PER           | `mnt_organization` → link(organization), `mnt_role` → text, `mnt_email` → text                                                                                                              |
    | organization               | ORG           | 공용 키만                                                                                                                                                                                   |
    | component                  | CMP           | `mnt_initiative` → link(initiative), `mnt_repo` → text, `mnt_stack` → text, `mnt_owner` → link(person), `mnt_depends_on` → link 다중(component)                                             |
    | initiative, project, issue | INI, PRJ, ISS | 공용 키는 편집하고 트래커 키(`mnt_status`, `mnt_priority` 등)는 읽기 전용으로 보여 준다                                                                                                     |

  - [ ] `objectIndex.ts`: `isInObjectTypeFolder`와 `mnt_object`가 둘 다 맞는 노트만 객체로 모으고 `parseObjectFileName`으로 ID와 제목을 붙인다. `metadataCache`의 `changed`, `deleted`와 vault `rename` 이벤트로 갱신한다.
  - [ ] `onload`에서 initiative, project, issue 폴더의 `object.json`에 `addObjectManifestUser`로 `atlas`를 더한다. Atlas 전용 타입 폴더와 `object.json`(`{"usedBy": ["atlas"], "idPrefix": "<기본 접두사>"}`)은 그 타입 객체를 처음 만들 때 만든다.
- **Verification gate**:
  - [ ] Static & unit check: `bun run lint && bun run typecheck && bun test`
  - [ ] Real-surface check: `bun run build` 뒤 `dist/minutiae-atlas/`에 `main.js`, `manifest.json`, `styles.css`가 있다. 배포하고 Obsidian에서 Atlas를 켠 뒤 세 `object.json`의 `usedBy`가 `["tracker", "atlas"]`이고 `idPrefix`가 남아 있다. 트래커 보드가 그대로 열린다.
- **You see**: `cat minutiae/object/issue/object.json`이 `tracker`, `atlas`, `"idPrefix": "ISS"`를 함께 보여 준다.
- **Notes**: None.

## Phase 2: 객체 페이지 헤더

- **Depends on**: Phase 1
- **Files**:
  - [ ] Create `apps/atlas/src/objectPage.ts`
  - [ ] Create `apps/atlas/src/fieldEditors.ts`
  - [ ] Edit `apps/atlas/src/main.ts`
  - [ ] Edit `apps/atlas/styles.css`
  - [ ] Create `apps/atlas/test/fieldEditors.test.ts`
- **Changes**:
  - [ ] 첫 단계로 헤더를 붙이는 두 방식을 scratch 플러그인으로 비교한다. 하나는 `MarkdownView`의 DOM에 요소를 삽입하는 방식이고 다른 하나는 `registerEditorExtension`의 CodeMirror 위젯이다. 라이브 프리뷰, 소스 모드, 읽기 모드에서 보이는지, 파일을 바꿔 열 때 다시 그려지는지, 스크롤과 함께 움직이는지로 고르고 결과를 Appendix A에 적는다.
  - [ ] 헤더는 타입 이름, ID, ID를 뗀 제목, 스키마의 필드를 보여 준다. 제목을 바꾸면 `app.fileManager.renameFile`로 `<ID> <새 제목>.md`로 바꾼다. 값 종류별 입력: text·number·date는 입력창, checkbox는 체크박스, choice는 드롭다운, link는 대상 타입 객체를 고르는 `AbstractInputSuggest`와 칩 목록이다. link 칩은 ID를 뗀 제목을 보이고 값은 `"[[<linktext>]]"`로 쓴다. choice 값이 선택지에 없으면(타입을 바꾼 노트 등) 그 값을 그대로 보여 준다. 값을 바꾸면 `app.fileManager.processFrontMatter`로 그 키만 쓴다.
  - [ ] 헤더가 보이는 노트에서는 Obsidian 속성 패널과 inline title을 CSS 클래스로 숨긴다. 같은 값이 접두사가 붙은 키로 한 번 더 보이거나 제목이 ID와 함께 한 번 더 보이지 않게 하려는 것이다.
- **Verification gate**:
  - [ ] Static & unit check: `bun run lint && bun run typecheck && bun test` (값 종류별 입력 → frontmatter 변경 계산과 제목 변경 → 새 파일 이름 계산을 테스트한다)
  - [ ] Real-surface check: 볼트에 decision 테스트 객체를 만들어 열고 Status를 accepted로 바꾸면 파일의 `mnt_status`가 `accepted`가 된다. 헤더에서 제목을 바꾸면 파일 이름의 ID는 그대로이고 제목 부분만 바뀐다. 같은 내용을 `minutiae/object/note/`로 옮긴 노트(`mnt_object: decision`)에는 헤더가 없다. 테스트 객체는 확인 뒤 지운다.
- **You see**: 객체 노트 위쪽에 `Decision · DEC-1`과 제목, Status, Date, Initiative 같은 이름의 헤더가 보이고 속성 패널은 보이지 않는다.
- **Notes**: None.

## Phase 3: 연결된 객체 영역

- **Depends on**: Phase 2
- **Files**:
  - [ ] Edit `apps/atlas/src/objectPage.ts`
  - [ ] Create `apps/atlas/src/backlinks.ts`
  - [ ] Create `apps/atlas/test/backlinks.test.ts`
- **Changes**:
  - [ ] `metadataCache.resolvedLinks`에서 이 객체를 가리키는 노트를 모으고 객체 인덱스로 타입을 붙여 타입별로 묶는다. 객체가 아닌 노트는 마지막 묶음에 둔다. 각 항목은 ID를 뗀 제목과 ID를 보이고 어느 키로 연결됐는지(또는 본문 링크인지) 보여 준다.
  - [ ] Phase 2에서 고른 방식으로 객체 페이지 아래쪽에 붙이고 링크가 바뀌면(`metadataCache` `resolved`) 다시 그린다.
- **Verification gate**:
  - [ ] Static & unit check: `bun run lint && bun run typecheck && bun test`
  - [ ] Real-surface check: initiative `INI-6 minutiae`를 열면 `mnt_initiative`로 연결된 project가 Project 묶음에 나온다(선행 스토리의 wikilink). `resolvedLinks`가 frontmatter 링크를 포함하는지 이 확인으로 함께 검증한다.
- **You see**: `minutiae` 페이지 아래에 Project 묶음과 `PRJ-12 Tracker UX UI 개선` 같은 project 목록이 보인다.
- **Notes**: None.

## Phase 4: `/` 새 객체 명령과 타입 지정

- **Depends on**: Phase 1
- **Files**:
  - [ ] Create `apps/atlas/src/create.ts`
  - [ ] Edit `apps/atlas/src/main.ts`
  - [ ] Create `apps/atlas/test/create.test.ts`
- **Changes**:
  - [ ] area를 뺀 모든 타입(Atlas 전용 6개와 initiative, project, issue)마다 새 객체 명령(예: `New decision`)을 등록한다. 제목을 입력받아 `nextObjectId`로 ID를 정하고 `minutiae/object/<type>/<ID> <제목>.md`를 만들고 `mnt_object`, `mnt_created`를 쓴다. ID는 파일을 만들기 바로 전에 계산하고 그 이름이 이미 있으면 다음 번호를 쓴다. 트래커 필드의 기본값은 트래커가 읽을 때 정한다(예: 상태가 없으면 backlog). 편집 중에 실행하면 커서 위치에 `[[<linktext>|<제목>]]`을 넣고 편집 중이 아니면 새 파일을 연다.
  - [ ] 타입 지정 명령(`Set object type`): 현재 노트에 area를 뺀 타입을 고르게 한다. 고른 타입의 새 ID를 받아 `mnt_object`를 쓰고(일반 노트이면 `mnt_created`도 넣는다) `app.fileManager.renameFile`로 `minutiae/object/<type>/<새 ID> <제목>.md`로 옮긴다. 제목은 객체이면 ID를 뗀 제목이고 일반 노트이면 파일 이름이다. 다른 키는 그대로 둔다. 같은 이름이 있으면 바꾸지 않는다.
  - [ ] 타입 폴더와 `object.json`이 없으면 만들고 `usedBy`에 `atlas`를, `idPrefix`에 기본 접두사를 넣는다.
- **Verification gate**:
  - [ ] Static & unit check: `bun run lint && bun run typecheck && bun test`
  - [ ] Real-surface check: 노트 편집 중 `/`를 입력하고 `New decision`을 고르면 `minutiae/object/decision/DEC-1 <제목>.md`가 생기고 커서 위치에 별칭 링크가 들어간다. `New issue`로 만든 이슈가 트래커 보드의 Backlog에 다음 ISS 번호로 나온다. 이 확인으로 코어 Slash commands가 플러그인 명령을 보여 주는지도 검증한다. 일반 노트에 타입 지정을 실행하면 노트가 ID가 붙어 타입 폴더로 옮겨지고 그 노트를 가리키던 링크가 열린다. 그 객체를 다시 다른 타입으로 지정하면 ID 접두사와 폴더가 바뀐다. 테스트 파일은 확인 뒤 지운다.
- **You see**: `/` 메뉴에 `New decision`, `New meeting` 같은 명령이 보인다.
- **Notes**: None.

## Phase 5: `@` 객체 링크

- **Depends on**: Phase 1
- **Files**:
  - [ ] Create `apps/atlas/src/linkSuggest.ts`
  - [ ] Edit `apps/atlas/src/main.ts`
  - [ ] Create `apps/atlas/test/linkSuggest.test.ts`
- **Changes**:
  - [ ] `registerEditorSuggest`로 `@` 제안을 등록한다. 줄 처음이나 공백 뒤의 `@`에서만 뜬다(`a@b.com`에서는 뜨지 않는다). 객체 인덱스의 모든 객체(공용 타입 포함)를 ID나 제목으로 거르고 제목, ID, 타입을 함께 보여 준다. 고르면 `@검색어`를 `[[<linktext>|<제목>]]`으로 바꾼다. 새 객체는 만들지 않는다.
- **Verification gate**:
  - [ ] Static & unit check: `bun run lint && bun run typecheck && bun test` (트리거 판정, ID·제목 필터, 정렬을 테스트한다)
  - [ ] Real-surface check: 노트에서 `@minu`를 입력하면 `minutiae`가 initiative `INI-6`으로 뜨고 고르면 `[[INI-6 minutiae|minutiae]]`가 들어간다. `@PRJ-2`로도 찾는다. 이메일 주소를 입력할 때는 목록이 뜨지 않는다.
- **You see**: `@` 입력 뒤 객체 목록이 ID, 타입과 함께 보이고 같은 제목 `유지보수`도 ID로 구분된다.
- **Notes**: None.

## Phase 6: 문서

- **Depends on**: Phase 3, Phase 4, Phase 5
- **Files**:
  - [ ] Edit `README.md`
  - [ ] Edit `docs/INDEX.md`
- **Changes**:
  - [ ] `README.md`에 Atlas 항목(타입, 폴더 규칙, `<ID> <제목>.md`, `object.json`의 `idPrefix`, `/`와 `@`, 타입 지정)을 더한다. 트래커 항목의 frontmatter 설명(`README.md:15`의 `type: initiative | project | issue`)을 `mnt_object`, `minutiae/object/<type>/` 규칙, 파일 이름 규칙으로 고치고 이슈 번호 접두사 설정 설명이 있으면 `object.json` 설명으로 바꾼다.
- **Verification gate**:
  - [ ] Static & unit check: `bun run lint`
  - [ ] Real-surface check: README에 적은 명령 이름과 키가 `apps/atlas/src`의 실제 이름과 같다(`grep`으로 대조).
- **You see**: README에 Atlas 항목이 있고 트래커 항목이 새 키와 파일 이름 규칙을 설명한다.
- **Notes**: None.

## Appendix A. Prototype evidence

- 볼트에서 코어 Slash commands와 Templates가 켜져 있다(`/Users/hg/note/brain/.obsidian/core-plugins.json`). Templates 폴더는 `obsidian/template`이다(`.obsidian/templates.json`).
- `obsidian.d.ts`에 템플릿을 적용하는 공개 API가 없다(`grep -i template` 결과 없음). 그래서 Templates 연동은 범위에서 뺐다.
- `CachedMetadata.frontmatterLinks`(1.4.0, `obsidian.d.ts:1458`), `registerEditorSuggest`(`obsidian.d.ts:5034`), `AbstractInputSuggest`(`obsidian.d.ts:294`)가 있다.
- 볼트 `.obsidian/app.json`의 `alwaysUpdateLinks`가 `true`라서 타입 지정과 제목 변경의 `renameFile`이 링크를 묻지 않고 고친다.
- 아직 확인하지 않은 것: 헤더를 붙이는 방식(Phase 2 첫 단계), `resolvedLinks`가 frontmatter 링크를 포함하는지(Phase 3 검증), 코어 Slash commands가 플러그인 명령을 보여 주는지(Phase 4 검증), `renameFile`이 frontmatter 링크도 고치는지(선행 스토리와 Phase 4 검증).

## Appendix B. Alternatives rejected

See [INTENT.md](./INTENT.md). 트래커 ID 규칙의 대안은 [`261221-tracker-ids`](../261221-tracker-ids/INTENT.md)에 있다.

- **Atlas 객체는 ID 없이 제목 = 파일 이름** — 제목이 같은 객체(볼트의 project `유지보수` 두 개)를 파일 이름으로 구분할 수 없고 트래커와 생성 규칙이 갈라진다.
- **Atlas 전용 타입 접두사를 Atlas 설정에 두기** — 트래커 타입과 같은 곳(`object.json`의 `idPrefix`)에 둔다. 스키마의 기본 접두사는 `object.json`을 처음 만들 때만 쓴다.
- **Atlas 헤더에서 트래커 필드 편집** — 상태와 우선순위 선택지가 트래커 코드에 있다. MVP에서는 읽기 전용으로 보여 주고 편집은 트래커에서 한다.
- **`@`에서 새 객체 만들기** — 사용자가 생성은 `/`에 두기로 했다.

## Appendix C. Risks

- **Phase 2 DOM 삽입 방식**: Obsidian 내부 DOM 구조에 기대면 업데이트나 다른 플러그인과 충돌할 수 있다. 프로토타입에서 CodeMirror 위젯과 비교해 고른다.
- **Phase 2 속성 패널과 inline title 숨김**: 원래 키를 보려면 소스 모드를 써야 한다. 헤더에 없는 키(예: `tags`)는 헤더 아래에 그대로 보여 준다. 탭 제목, 파일 탐색기, 빠른 전환기는 ID가 붙은 파일 이름을 보인다.
- **Phase 4 타입 변경과 ID**: 타입을 바꾸면 ID가 바뀐다. 볼트 안의 링크는 고쳐지지만 볼트 밖(커밋 메시지, 대화, MCP 기록)에 적힌 이전 ID는 그대로다. 이전 타입의 키는 남아서 새 타입 헤더에 선택지 밖 값으로 보일 수 있다.
- **Phase 4 번호 경쟁**: 트래커와 Atlas가 같은 타입 객체를 거의 동시에 만들면 같은 번호를 계산할 수 있다. 만들기 바로 전에 계산하고 이름이 있으면 다음 번호를 써서 덮어쓰지 않는다.
- **Phase 5 별칭 링크**: 제목을 바꾸면 `renameFile`이 링크 대상은 고치지만 `|<제목>` 별칭은 이전 제목으로 남는다.
- **Phase 5 `@` 충돌**: 다른 플러그인이 `@` 제안을 쓰면 둘 다 뜰 수 있다. Real-surface 확인에서 본다.
