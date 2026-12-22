# Atlas 객체 기반 노트 플러그인 `minutiae-atlas` 추가

- **Goal**: 새 플러그인 `minutiae-atlas`(`apps/atlas`)가 `minutiae/object/<type>/`의 노트를 타입이 있는 객체로 다룬다. 객체를 열면 타입마다 다른 화면이 나온다. 문서형(decision, meeting, note, issue)은 본문이 중심이고 허브형(initiative, project, person, organization, component)은 연결된 객체가 중심이고 본문은 접힌 메모다. 화면은 Atlas 홈처럼 테두리와 그림자 없이 간격과 얇은 선으로 구역을 나눈다. [mockup.html](./mockup.html)은 타입별 화면에 무엇을 보일지의 기준이고 레트로 장식은 2026-12-22에 뺐다. 편집 중에는 `/`로 새 객체를 만들고 `@`로 기존 객체를 링크한다. Atlas 객체도 트래커와 같은 규칙으로 ID를 가진다(파일 이름 `<ID> <제목>.md`, 접두사는 `object.json`의 `idPrefix`).
- **Success criteria**:
  - `bun run build`가 `dist/minutiae-atlas/`를 만들고 `bun run lint`, `bun run typecheck`, `bun test`가 통과한다.
  - Atlas를 켜면 `minutiae/object/{initiative,project,issue}/object.json`의 `usedBy`에 `atlas`가 추가되고 `tracker`와 `idPrefix`는 남는다.
  - 타입 폴더와 `mnt_object`가 맞는 노트를 열면 그 타입의 화면이 mockup.html의 구성대로 나온다. 폴더나 `mnt_object`가 맞지 않는 노트는 일반 Obsidian 노트로 열린다.
  - 모든 객체 화면에 타입, ID, ID를 뗀 제목이 보인다. 제목을 바꾸면 ID는 그대로 두고 파일 이름이 바뀐다. 필드를 바꾸면 frontmatter의 그 `mnt_*` 키만 바뀐다. 트래커 키는 읽기 전용이다.
  - 문서형 화면에서 본문은 Obsidian 에디터로 편집한다. 허브형 화면에서 메모를 펼치면 같은 에디터가 나온다.
  - 계산 영역이 맞는 값을 보인다: decision 대체 사슬, meeting 액션 아이템과 이전·다음 미팅, initiative의 project 진행률과 관련 사람, project의 상태별 issue, person의 미팅 이력, organization의 소속 사람, component의 의존 관계.
  - 편집 중 `/` 메뉴의 새 객체 명령이 타입 폴더에 `<ID> <제목>.md`를 타입별 기본 본문과 함께 만들고 커서 위치에 `[[<ID> <제목>|<제목>]]`을 넣는다. Atlas에서 만든 initiative, project, issue가 트래커 보드에 나오고 번호가 이어진다.
  - 화면의 만들기 버튼(대체 결정, 다음 미팅, 이 사람과 미팅, 액션 아이템을 이슈로 등)이 관계를 미리 채운 객체를 만든다.
  - `@`를 입력하면 객체 목록이 ID, 제목, 타입과 함께 뜨고 고르면 `[[<ID> <제목>|<제목>]]`이 들어간다.
  - 타입 지정 명령이 일반 노트를 새 ID로 타입 폴더에 옮기고 `mnt_object`를 넣는다. 객체에 실행하면 새 타입의 ID와 폴더로 옮긴다. 그 노트를 가리키던 링크는 계속 열린다.
  - 라이트와 다크 테마에서 모두 읽을 수 있다. Atlas를 켠 뒤에도 트래커 보드, 모달, 드래그 앤 드롭이 그대로 동작한다.
- **Out of scope**: Bases 컬렉션 뷰(`registerBasesView`), 커스텀 타입과 사용자 정의 레이아웃, Obsidian 코어 Templates 연동(공개 API 없음), Atlas 화면에서 트래커 필드 편집, area를 Atlas에서 만들기, 트래커에서 Atlas 전용 타입 만들기, 탭 제목과 파일 탐색기에서 ID 숨기기, `secrets/` 별도 처리, 블록 단위 객체, Atlas 객체의 MCP 노출, 모바일 화면 확인.
- **Phase order & dependencies**: Phase 1 (뼈대, 스키마, 객체 인덱스) -> Phase 2 (객체 페이지 틀과 공용 블록) -> Phase 3 (관계 계산) -> Phase 4 (문서형 화면), Phase 5 (허브형 화면) -> Phase 6 (생성과 타입 지정) -> Phase 7 (`@` 링크) -> Phase 8 (문서). Phase 7은 Phase 1 뒤 언제든 할 수 있다. 선행 스토리 [`261221-tracker-ids`](../261221-tracker-ids/)는 끝났다.

목표 구조:

```text
packages/shared/src/objectIds.ts         파일 이름 ↔ ID·제목, 다음 ID 계산 (선행 스토리)
packages/shared/src/objectFolders.ts     타입 폴더 경로, object.json(usedBy, idPrefix)
packages/shared/src/entityColors.ts      mnt_color 색상표 (트래커에서 옮긴다)
apps/atlas/
  manifest.json                          id minutiae-atlas, isDesktopOnly false
  styles.css                             트래커 디자인 토큰 + Atlas 블록
  src/main.ts                            Plugin 수명주기, 명령, 이벤트 등록
  src/schema.ts                          타입 스키마 (필드, 값 종류, 링크 대상, 기본 접두사, 기본 본문)
  src/objectIndex.ts                     타입 폴더 + mnt_object로 객체 목록 유지
  src/objectGraph.ts                     키별 정방향·역방향 링크, 본문 링크, 계산 질의
  src/page/mount.ts                      MarkdownView에 화면을 붙이고 떼기
  src/page/blocks.ts                     공용 블록 (헤더, 필드, 패널, 목록, 카드, 배지, 진행 막대, 타임라인, 접힌 메모)
  src/page/fieldEditors.ts               값 종류별 입력
  src/page/layouts/<type>.ts             타입별 화면 9개
  src/create.ts                          새 객체, 타입 지정, 기본 본문
  src/linkSuggest.ts                     @ EditorSuggest
  test/
```

## Phase 1: Atlas 뼈대와 타입 스키마, 객체 인덱스

- **Depends on**: None
- **Files**:
  - [x] Create `apps/atlas/manifest.json`, `apps/atlas/styles.css`, `apps/atlas/src/main.ts`
  - [x] Create `apps/atlas/src/schema.ts`, `apps/atlas/src/objectIndex.ts`
  - [x] Create `apps/atlas/test/schema.test.ts`, `apps/atlas/test/objectIndex.test.ts`
- **Changes**:
  - [x] `manifest.json`: id `minutiae-atlas`, name `Minutiae Atlas`, `isDesktopOnly: false`, `minAppVersion`은 트래커와 같은 `1.6.6`. `script/build.ts`의 `findApps`가 `manifest.json`이 있는 앱을 모두 빌드하므로 빌드 스크립트는 고치지 않는다.
  - [x] `schema.ts`: 필드 종류 `text`, `number`, `date`, `datetime`, `checkbox`, `choice`, `link`(대상 타입, 단일 또는 다중)를 정의하고 아래 타입 스키마를 데이터로 둔다. 모든 객체는 공용 키 `mnt_object`, `mnt_created`, `mnt_description`, `mnt_related`를 쓴다. 화면에 보이는 이름은 키에서 `mnt_`를 뗀 값이다.

    | 타입         | 묶음   | 기본 접두사 | 필드 (키 → 값 종류)                                                                                                                                                                      |
    | :----------- | :----- | :---------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | decision     | 문서형 | DEC         | `mnt_status` → choice(proposed, accepted, superseded), `mnt_date` → date, `mnt_initiative` → link(initiative), `mnt_component` → link 다중(component), `mnt_supersedes` → link(decision) |
    | meeting      | 문서형 | MTG         | `mnt_date` → datetime, `mnt_duration` → number(분), `mnt_attendees` → link 다중(person), `mnt_initiative` → link(initiative)                                                             |
    | note         | 문서형 | NOTE        | `mnt_initiative` → link(initiative)                                                                                                                                                      |
    | issue        | 문서형 | ISS         | 트래커 키(`mnt_status`, `mnt_priority`, `mnt_project`, `mnt_labels`)를 읽기 전용으로 보인다                                                                                              |
    | initiative   | 허브형 | INI         | `mnt_color`와 트래커 키는 읽기 전용, `mnt_description`은 편집                                                                                                                            |
    | project      | 허브형 | PRJ         | 트래커 키(`mnt_status`, `mnt_initiative`, `mnt_color`)를 읽기 전용으로 보인다                                                                                                            |
    | person       | 허브형 | PER         | `mnt_organization` → link(organization), `mnt_role` → text, `mnt_email` → text                                                                                                           |
    | organization | 허브형 | ORG         | 공용 키만                                                                                                                                                                                |
    | component    | 허브형 | CMP         | `mnt_initiative` → link(initiative), `mnt_repo` → text, `mnt_stack` → text 다중, `mnt_owner` → link(person), `mnt_depends_on` → link 다중(component)                                     |

  - [x] `objectIndex.ts`: `isInObjectTypeFolder`와 `mnt_object`가 둘 다 맞는 노트만 객체로 모으고 `parseObjectFileName`으로 ID와 제목을 붙인다. `metadataCache`의 `changed`, `deleted`와 vault `rename` 이벤트로 갱신하고 바뀔 때 구독자에게 알린다.
  - [x] `onload`에서 initiative, project, issue 폴더의 `object.json`에 `addObjectManifestUser`로 `atlas`를 더한다. Atlas 전용 타입 폴더와 `object.json`(`{"usedBy": ["atlas"], "idPrefix": "<기본 접두사>"}`)은 그 타입 객체를 처음 만들 때 만든다.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint && bun run typecheck && bun test`
  - [x] Real-surface check: `bun run build` 뒤 `dist/minutiae-atlas/`에 `main.js`, `manifest.json`, `styles.css`가 있다. 배포하고 `obsidian plugin:enable id=minutiae-atlas`로 켠 뒤 세 `object.json`의 `usedBy`가 `["tracker", "atlas"]`이고 `idPrefix`가 남아 있다. 트래커 보드가 그대로 열린다.
- **You see**: `cat minutiae/object/issue/object.json`이 `tracker`, `atlas`, `"idPrefix": "ISS"`를 함께 보여 준다.
- **Notes**: `objectManifest.ts`(공용 타입 `object.json` 갱신)와 `obsidianVault.ts`(Obsidian 연결)를 더 만들었다. 트래커 키는 읽기 전용 text, 관계 키는 읽기 전용 link다.

## Phase 2: 객체 페이지 틀과 공용 블록

- **Depends on**: Phase 1
- **Files**:
  - [x] Create `apps/atlas/src/page/mount.ts`, `apps/atlas/src/page/blocks.ts`, `apps/atlas/src/page/fieldEditors.ts`
  - [x] Create `apps/atlas/src/page/layouts/default.ts`
  - [x] Move `apps/tracker/src/entityColors.ts` → `packages/shared/src/entityColors.ts` (트래커 import를 고친다)
  - [x] Edit `apps/atlas/src/main.ts`, `apps/atlas/styles.css`
  - [x] Create `apps/atlas/test/fieldEditors.test.ts`, `apps/atlas/test/blocks.test.ts`
- **Changes**:
  - [x] 첫 단계로 화면을 붙이는 두 방식을 비교한다. 하나는 `MarkdownView`의 DOM(본문 스크롤 영역의 위와 아래)에 요소를 삽입하는 방식이고 다른 하나는 `registerEditorExtension`의 CodeMirror 위젯이다. 라이브 프리뷰, 소스 모드, 읽기 모드에서 보이는지, 파일을 바꿔 열 때 다시 그려지는지, 스크롤과 함께 움직이는지, 허브형처럼 본문을 접을 수 있는지로 고르고 결과를 Appendix A에 적는다.
  - [x] `mount.ts`: `file-open`, `layout-change`, 객체 인덱스 변경 때 열린 `MarkdownView`마다 객체인지 보고 그 타입의 레이아웃을 붙이거나 뗀다. 객체가 아니면 아무것도 붙이지 않는다. 레이아웃은 `{ above(ctx), below(ctx), collapseBody }`를 돌려주는 모듈이다.
  - [x] `styles.css`: 트래커 `styles.css`의 디자인 토큰(색, 선 굵기, 그림자, `corner-shape: notch`, 줄무늬 제목 표시줄, 라이트·다크 값)을 Atlas 화면 루트 클래스 아래에 옮겨 쓴다. 블록 모양은 mockup.html을 따른다.
  - [x] `blocks.ts`: mockup.html의 부품을 DOM 함수로 만든다. 객체 헤더(줄무늬 제목 표시줄, 타입 기호, ID 태그, 제목, 필드 영역), 패널, 목록, 카드, 칩, 상태 배지, 진행 막대, 타임라인, 통계 칸, 접힌 메모, 배너. 칩과 목록 항목을 누르면 그 객체를 연다.
  - [x] 헤더의 제목을 바꾸면 `app.fileManager.renameFile`로 `<ID> <새 제목>.md`로 바꾼다. 필드 입력: text·number·date·datetime은 입력창, checkbox는 체크박스, choice는 드롭다운, link는 대상 타입 객체를 고르는 `AbstractInputSuggest`와 칩 목록이다. link 값은 `"[[<linktext>]]"`로 쓴다. choice 값이 선택지에 없으면 그 값을 그대로 보인다. 값은 `app.fileManager.processFrontMatter`로 그 키만 쓴다. 읽기 전용 필드에는 자물쇠 표시를 붙인다.
  - [x] 객체 화면에서는 Obsidian 속성 패널과 inline title을 CSS 클래스로 숨긴다.
  - [x] `default.ts`: 헤더 + 본문 + 연결 한 줄. 커스텀 타입과 아직 화면이 없는 타입이 쓴다.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint && bun run typecheck && bun test` (값 종류별 입력 → frontmatter 변경, 제목 → 새 파일 이름 계산을 테스트한다)
  - [ ] Real-surface check: 볼트에 decision 테스트 객체를 만들어 열면 헤더가 보이고 status를 accepted로 바꾸면 파일의 `mnt_status`가 `accepted`가 된다. 제목을 바꾸면 ID는 그대로다. 같은 노트를 다른 타입 폴더로 옮기면 화면이 사라진다. 라이트와 다크 테마에서 캡처한다. 테스트 객체는 확인 뒤 지운다.
- **You see**: 객체 노트 위쪽에 트래커와 같은 회색 창 테두리와 줄무늬 제목 표시줄의 헤더가 보이고 속성 패널은 보이지 않는다.
- **Notes**: 화면은 DOM 삽입으로 붙였다(`.cm-sizer`의 inline title 앞과 `.cm-contentContainer` 뒤, 읽기 모드는 `.markdown-preview-sizer`). 볼트에서 decision 테스트 객체의 헤더가 다크 테마로 보이고 속성 패널이 숨겨지는 것을 캡처로 확인했다. 속성 패널은 `!important` 없이는 숨겨지지 않았다. 헤더에서 값을 바꾸는 확인과 라이트 테마 캡처는 아직이다. 파일은 계획보다 많다(`header.ts`, `context.ts`, `objectQuery.ts`, `wikilink.ts`, `typeLook.ts`, `pageClasses.ts`, `pageActions.ts`, `linkPicker.ts`). 사용자 요청으로 헤더와 패널의 좌우 여백(`--file-margins`)을 없애 본문 너비에 맞췄다.

## Phase 3: 관계 계산

- **Depends on**: Phase 1
- **Files**:
  - [x] Create `apps/atlas/src/objectGraph.ts`
  - [x] Create `apps/atlas/test/objectGraph.test.ts`
- **Changes**:
  - [x] `metadataCache`의 `frontmatterLinks`와 본문 `links`로 객체마다 키별 정방향 링크와 역방향 링크(어느 키로 연결됐는지, 본문인지)를 만든다. 객체 인덱스 변경과 `resolved` 이벤트로 갱신한다.
  - [x] 화면이 쓰는 질의를 순수 함수로 둔다.
    - decision 대체 사슬: `mnt_supersedes`를 앞뒤로 따라간다. 이 결정을 대체한 결정이 있으면 배너용으로 돌려준다.
    - meeting: 본문 체크박스(`listItems`의 `task`)를 액션 아이템으로 모은다. 같은 initiative의 meeting을 `mnt_date`로 정렬해 이전·다음을 찾는다. 이 미팅을 가리키는 decision과 issue를 찾는다.
    - initiative: 이 initiative를 가리키는 project(상태 `progressing`, `ongoing`, `paused`), decision, component, meeting. project 진행률은 그 project를 가리키는 issue 중 `done` 수 / `canceled`를 뺀 수다. 관련 사람은 이 initiative의 meeting 참석자를 세어 정렬한다.
    - project: 그 project의 issue를 Todo(`backlog`, `todo`), In Progress(`progressing`, `paused`), Done(`done`)으로 묶는다. 관련 decision, meeting.
    - person: `mnt_attendees`로 이 사람을 가리키는 meeting을 날짜 역순으로, `mnt_owner`로 가리키는 component, 이 사람을 가리키는 decision.
    - organization: `mnt_organization`으로 가리키는 person, 그 사람들이 참석한 meeting과 그 meeting의 initiative.
    - component: `mnt_depends_on` 정방향(의존하는 것)과 역방향(의존받는 것), 이 component를 가리키는 decision, 열린 issue(본문이나 `mnt_related`로 연결된 것).
  - [x] 트래커 상태 값은 트래커와 같은 문자열로 읽는다. 트래커 코드를 import하지 않는다.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint && bun run typecheck && bun test` (질의마다 가짜 인덱스로 테스트한다)
  - [ ] Real-surface check: 배포 뒤 개발자 콘솔에서 initiative `INI-6 minutiae`의 질의 결과를 찍어 트래커 보드의 project, issue 수와 맞춘다. `resolvedLinks`와 `frontmatterLinks`가 frontmatter 링크를 포함하는지 이 확인으로 함께 검증한다.
- **You see**: 콘솔에 minutiae의 project 목록과 진행률이 나온다.
- **Notes**: None.

## Phase 4: 문서형 화면

- **Depends on**: Phase 2, Phase 3
- **Files**:
  - [x] Create `apps/atlas/src/page/layouts/{decision,meeting,note,issue}.ts`
  - [x] Edit `apps/atlas/styles.css`
  - [x] Create `apps/atlas/test/layouts.doc.test.ts`
- **Changes**:
  - [x] mockup.html의 각 화면대로 만든다. 본문은 Obsidian 에디터 그대로이고 레이아웃은 본문 위(헤더)와 아래·옆(패널)을 채운다.
    - decision: 상태 배지와 날짜, 대체된 결정이면 제목 위 배너("DEC-7로 대체됨"), 대체 사슬 패널, 영향받는 곳 패널.
    - meeting: 날짜·시간과 길이, 참석자 아바타, 이전·다음 미팅 버튼, 액션 아이템 패널(완료 수 / 전체), 이 미팅에서 나온 것 패널.
    - note: 얇은 헤더와 연결 한 줄.
    - issue: 트래커 필드는 자물쇠와 함께 읽기 전용, `트래커에서 열기` 버튼, 연결된 문서 패널.
  - [x] 만들기 버튼은 Phase 6 전까지 숨긴다.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint && bun run typecheck && bun test`
  - [ ] Real-surface check: 볼트에 decision 두 개(앞 결정을 뒤 결정이 대체), meeting 두 개(같은 initiative), note 하나를 만들고 각 화면을 라이트·다크로 캡처해 mockup.html과 나란히 본다. 실제 issue(`ISS-22`)를 열어 트래커 값이 보이고 편집되지 않는 것을 본다. `트래커에서 열기`가 트래커 모달을 연다. 테스트 객체는 확인 뒤 지운다.
- **You see**: 대체된 decision을 열면 제목 위에 대체 배너가 보인다.
- **Notes**: None.

## Phase 5: 허브형 화면

- **Depends on**: Phase 2, Phase 3
- **Files**:
  - [x] Create `apps/atlas/src/page/layouts/{initiative,project,person,organization,component}.ts`
  - [x] Edit `apps/atlas/styles.css`
  - [x] Create `apps/atlas/test/layouts.hub.test.ts`
- **Changes**:
  - [x] mockup.html의 각 화면대로 만든다. 연결 영역이 본문 위에 오고 본문은 접힌 메모로 아래에 있다. 펼친 상태는 노트마다 기억한다.
    - initiative: 색 견본과 설명, 통계 칸(진행 중 project, 열린 issue, decision, 마지막 미팅), 진행 중 project 카드(상태 배지, 진행 막대), 최근 decision, component 카드, 최근 meeting 타임라인, 관련 사람.
    - project: 상태 배지와 진행 막대, `트래커에서 열기`, 상태별 issue 세 칸(읽기 전용), 관련 decision과 meeting.
    - person: 프로필 카드(머리글자 아바타, 역할, 조직, 이메일), 함께한 미팅 타임라인, 담당 component, 관련 decision.
    - organization: 소속 사람 카드, 관련 initiative, 최근 meeting.
    - component: 저장소, 스택 칩, 담당자, 의존 관계 그림(의존하는 것 → 이 컴포넌트 ← 의존받는 것), ADR 패널, 열린 issue 패널.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint && bun run typecheck && bun test`
  - [ ] Real-surface check: `INI-6 minutiae`와 `PRJ-12 Tracker UX UI 개선`을 열어 project 진행률과 issue 묶음이 트래커 보드와 같은지 본다. person, organization, component 테스트 객체를 만들어 각 화면을 라이트·다크로 캡처해 mockup.html과 나란히 본다. 테스트 객체는 확인 뒤 지운다.
- **You see**: minutiae 페이지에 project 카드와 진행 막대가 보이고 본문은 접혀 있다.
- **Notes**: 볼트의 `INI-6 minutiae`, `PRJ-12 Tracker UX UI 개선`, `ISS-22`, 테스트 decision을 다크 테마로 캡처해 확인했다(PRJ-12 진행률 11/14, 상태별 issue 묶음). 측면 패널은 본문 아래 한 열로 두었다. `트래커에서 열기`는 트래커에 객체별 열기 API가 없어서 보드만 연다. 트래커 내부 키 `mnt_order`는 헤더에서 숨겼다. person, organization, component, meeting 화면과 라이트 테마는 아직 실제 볼트에서 보지 않았다.

## Phase 6: 생성과 타입 지정

- **Depends on**: Phase 4, Phase 5
- **Files**:
  - [x] Create `apps/atlas/src/create.ts`
  - [x] Edit `apps/atlas/src/main.ts`, `apps/atlas/src/page/layouts/*.ts`
  - [x] Create `apps/atlas/test/create.test.ts`
- **Changes**:
  - [x] area를 뺀 모든 타입마다 새 객체 명령(예: `New decision`)을 등록한다. 제목을 입력받아 `nextObjectId`로 ID를 정하고 `minutiae/object/<type>/<ID> <제목>.md`를 만든다. ID는 만들기 바로 전에 계산하고 그 이름이 있으면 다음 번호를 쓴다. `mnt_object`, `mnt_created`와 미리 채울 관계를 쓰고 타입별 기본 본문(decision: Context, Decision, Consequences / meeting: 안건, 메모, 액션 아이템)을 넣는다. 트래커 필드 기본값은 트래커가 읽을 때 정한다. 편집 중에 실행하면 커서 위치에 `[[<linktext>|<제목>]]`을 넣고 아니면 새 파일을 연다.
  - [x] 화면의 만들기 버튼을 켠다: 대체 결정 만들기(새 decision에 `mnt_supersedes`, 이전 결정의 상태를 `superseded`로), 다음 미팅 만들기(같은 initiative와 참석자), 이 사람과 미팅, 액션 아이템을 이슈로(항목 문장을 제목으로 하고 미팅 initiative의 진행 중 project를 고르게 한다), 허브형 패널의 `+ project`, `+ 사람`, `+ decision`(이 객체를 미리 채운다).
  - [x] 타입 지정 명령(`Set object type`): 현재 노트에 area를 뺀 타입을 고르게 하고 새 ID를 받아 `mnt_object`를 쓰고(일반 노트이면 `mnt_created`도) `app.fileManager.renameFile`로 `minutiae/object/<type>/<새 ID> <제목>.md`로 옮긴다. 다른 키는 그대로 둔다. 같은 이름이 있으면 바꾸지 않는다.
  - [x] 타입 폴더와 `object.json`이 없으면 만들고 `usedBy`에 `atlas`를, `idPrefix`에 기본 접두사를 넣는다.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint && bun run typecheck && bun test`
  - [ ] Real-surface check: 노트 편집 중 `/`를 입력하고 `New decision`을 고르면 `minutiae/object/decision/DEC-<n> <제목>.md`가 기본 본문과 함께 생기고 커서 위치에 별칭 링크가 들어간다. 이 확인으로 코어 Slash commands가 플러그인 명령을 보여 주는지도 검증한다. `New issue`로 만든 이슈가 트래커 보드의 Backlog에 다음 ISS 번호로 나온다. 대체 결정 만들기를 누르면 이전 결정에 배너가 뜬다. 일반 노트에 타입 지정을 실행하면 ID가 붙어 타입 폴더로 옮겨지고 그 노트를 가리키던 링크가 열린다. 테스트 파일은 확인 뒤 지운다.
- **You see**: `/` 메뉴에 `New decision`, `New meeting` 같은 명령이 보인다.
- **Notes**: `create.ts`(Obsidian 없이 테스트하는 ID 계산, 본문 만들기, 타입 지정 경로)와 `createPlans.ts`(버튼이 미리 채우는 값)를 순수 모듈로 두고 Obsidian 쪽은 `objectCreator.ts`, `commands.ts`, `dialogs.ts`로 나눴다. 대체 결정 버튼은 아직 대체되지 않은 decision에만 보이고, 액션 아이템을 이슈로 만들 때 이슈가 미팅을 `mnt_related`로 가리킨다(미팅의 "이 미팅에서 나온 것"에 나오게). 미팅 initiative에 진행 중 project가 없으면 project 없이 이슈를 만든다. 일반 노트의 `mnt_created`는 파일 생성 시각으로 채운다. area 폴더의 노트는 타입을 바꾸지 않는다. 볼트에서 `/` 메뉴가 명령을 보여 주는지는 아직 확인하지 않았다. 볼트에서 테스트 decision의 `+ 대체 결정 만들기`로 `DEC-2`가 `mnt_supersedes`와 기본 본문을 가지고 생겼고 이전 결정이 `superseded`가 되어 대체 배너가 떴다. `decision` 폴더와 `object.json`(`usedBy: ["atlas"]`)도 이때 생겼다. 테스트 파일과 폴더는 지웠다. `/` 메뉴 노출, 타입 지정, `New issue`의 트래커 보드 표시는 아직 확인하지 않았다.

## Phase 7: `@` 객체 링크

- **Depends on**: Phase 1
- **Files**:
  - [x] Create `apps/atlas/src/linkSuggest.ts`
  - [x] Edit `apps/atlas/src/main.ts`
  - [x] Create `apps/atlas/test/linkSuggest.test.ts`
- **Changes**:
  - [x] `registerEditorSuggest`로 `@` 제안을 등록한다. 줄 처음이나 공백 뒤의 `@`에서만 뜬다(`a@b.com`에서는 뜨지 않는다). 객체 인덱스의 모든 객체를 ID나 제목으로 거르고 타입 기호, 제목, ID를 트래커 제안 목록과 같은 모양으로 보인다. 고르면 `@검색어`를 `[[<linktext>|<제목>]]`으로 바꾼다.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint && bun run typecheck && bun test` (트리거 판정, ID·제목 필터, 정렬)
  - [ ] Real-surface check: 노트에서 `@minu`를 입력하면 `minutiae`가 `INI-6`으로 뜨고 고르면 `[[INI-6 minutiae|minutiae]]`가 들어간다. `@PRJ-2`로도 찾는다. 이메일 주소를 입력할 때는 목록이 뜨지 않는다.
- **You see**: `@` 입력 뒤 객체 목록이 ID, 타입과 함께 보이고 같은 제목 `유지보수`도 ID로 구분된다.
- **Notes**: 트리거 판정과 정렬은 Obsidian 없이 테스트하도록 `mention.ts`에 두고 `linkSuggest.ts`는 `EditorSuggest`만 맡는다. 검색어에는 공백이 들어갈 수 있다(제목이 여러 단어여서). 실제 볼트에서 `@` 목록은 확인하지 못했다. GUI 자동 입력이 한글 입력기 상태라 `@minu`가 깨졌다.

## Phase 8: 문서

- **Depends on**: Phase 6, Phase 7
- **Files**:
  - [x] Edit `README.md`, `docs/INDEX.md`
- **Changes**:
  - [x] `README.md`에 Atlas 항목(타입과 묶음, 폴더와 파일 이름 규칙, `object.json`의 `idPrefix`, 타입별 화면, `/`와 `@`, 타입 지정)을 더한다. 트래커 항목의 frontmatter 설명(`README.md:15`의 `type: initiative | project | issue`)을 `mnt_object`, `minutiae/object/<type>/`, 파일 이름 규칙으로 고친다.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint`
  - [ ] Real-surface check: README에 적은 명령 이름과 키가 `apps/atlas/src`의 실제 이름과 같다(`grep`으로 대조).
- **You see**: README에 Atlas 항목이 있다.
- **Notes**: None.

## Phase 9: Atlas 홈과 타입 인덱스

- **Depends on**: Phase 6
- **Files**:
  - [x] Create `apps/atlas/src/home/view.ts` (ItemView), `apps/atlas/src/home/homePage.ts`, `apps/atlas/src/home/indexes/<type>.ts`
  - [x] Edit `apps/atlas/src/main.ts`, `apps/atlas/src/page/header.ts`, `apps/atlas/styles.css`
  - [x] Create `apps/atlas/test/home.test.ts`, `apps/atlas/test/indexes.test.ts`
- **Changes**:
  - [x] [mockup-home.html](./mockup-home.html)대로 Atlas 탭 하나(`ItemView`)를 만든다. 왼쪽은 Home과 타입 목록(문서형, 허브형, 객체 수), 오른쪽은 선택한 화면이다. 왼쪽 리본 아이콘과 `Open Atlas` 명령으로 열고 이미 열려 있으면 그 탭으로 간다. 마지막으로 본 화면을 기억한다.
  - [x] Home: 전체 객체 검색(ID, 제목), 빠른 만들기 버튼, 타입 칸 9개(객체 수), 최근 수정 객체, 검토 대기 decision(`proposed`), 열린 액션 아이템.
  - [x] 타입 인덱스 공통 틀: 검색, `+ New <type>`, 필터 칩, 정렬. 기본 보기만 만든다(decision 기록표, meeting 일정표, note 최근 수정 목록, issue 트래커 입구와 표, initiative 카드, project initiative별 표, person 조직별 갤러리, organization 카드, component 격자). 다른 보기 버튼은 이번에 넣지 않는다.
  - [x] 항목을 누르면 객체 노트를 연다. 객체 화면 제목 표시줄의 타입 이름을 누르면 Atlas 탭의 그 타입 인덱스를 연다.
  - [x] 객체 인덱스와 관계 그래프가 바뀌면 다시 그린다.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint && bun run typecheck && bun test`
  - [ ] Real-surface check: 리본 아이콘으로 Atlas 탭을 열고 Home의 타입별 수가 볼트의 객체 수와 같다. 각 타입 인덱스를 열어 mockup-home.html과 나란히 본다. 항목과 제목 표시줄 링크가 맞는 곳으로 간다.
- **You see**: 리본 아이콘을 누르면 Atlas Home 탭이 열린다.
- **Notes**: 계획한 파일 밖에 `home/{types,time,common,homeBlocks,frame,atlasScreens,indexes/index}.ts`와 `test/{atlasScreens.test.ts,homeFixtures.ts}`를 더했다. 화면 그리기와 데이터 만들기는 Obsidian 없이 테스트하도록 `atlasScreens.ts`(화면 전환, 검색, 칩)와 타입별 `indexes/<type>.ts`(모델 + 그리기)에 두고 `view.ts`만 `ItemView`를 맡는다. 검색 상자는 화면을 바꿀 때만 새로 만들어 입력 중 포커스와 한글 조합이 유지된다. 검색 순위는 `mention.ts`의 `rankObjects`(상한 없는 순위)를 `@` 제안, Home 검색, 인덱스 검색이 함께 쓴다. 필터 칩은 같은 묶음 안에서는 OR, 묶음끼리는 AND이고 아무것도 켜지 않으면 모두 보인다. 정렬은 고정이고 툴바에 글자로만 보인다(decision 날짜 ↓와 대체된 결정 맨 아래, meeting 날짜 ↓, note 최근 수정 ↓, issue ID ↓, 허브형 이름, project와 person은 initiative·조직별 묶음). issue 인덱스는 decision, meeting, note가 연결된 issue만 보이고 그런 issue가 하나도 없으면 열린 issue를 모두 보인다. 열린 액션 아이템은 미완료 체크박스가 있는 meeting의 본문을 `NoteLines`로 읽어 모으고 본문을 아직 못 읽은 meeting은 읽힌 뒤에 나타난다. 목업의 보기 전환 버튼, `+ Filter`, `⌘K`, 설명 문구는 넣지 않았다. `Open Atlas`는 이미 열린 탭이 있으면 그 탭으로 가고, 제목 표시줄의 타입 이름은 그 탭의 해당 인덱스를 연다. 탭 제목은 화면과 상관없이 `Atlas`다. 헤드리스 Chrome으로 같은 DOM 코드와 `styles.css`를 그려 Home과 아홉 타입 인덱스를 라이트로, Home을 다크로 확인했다. 실제 볼트 확인은 아직이다.

## Appendix A. Prototype evidence

- 볼트에서 코어 Slash commands와 Templates가 켜져 있다(`/Users/hg/note/brain/.obsidian/core-plugins.json`). Templates 폴더는 `obsidian/template`이다(`.obsidian/templates.json`).
- `obsidian.d.ts`에 템플릿을 적용하는 공개 API가 없다(`grep -i template` 결과 없음). 그래서 Templates 연동은 범위에서 뺐다.
- `CachedMetadata.frontmatterLinks`(1.4.0, `obsidian.d.ts:1458`), `registerEditorSuggest`(`obsidian.d.ts:5034`), `AbstractInputSuggest`(`obsidian.d.ts:294`)가 있다.
- 볼트 `.obsidian/app.json`의 `alwaysUpdateLinks`가 `true`라서 타입 지정과 제목 변경의 `renameFile`이 링크를 묻지 않고 고친다.
- mockup.html은 트래커 `apps/tracker/styles.css`의 토큰 값을 그대로 썼다. 헤드리스 Chrome으로 decision과 initiative 화면을 캡처해 레이아웃을 확인했다. 사용자가 디자인을 승인했다.
- 아직 확인하지 않은 것: 화면을 붙이는 방식(Phase 2 첫 단계), `resolvedLinks`가 frontmatter 링크를 포함하는지(Phase 3 검증), 코어 Slash commands가 플러그인 명령을 보여 주는지(Phase 6 검증), `renameFile`이 frontmatter 링크도 고치는지(Phase 6 검증).

## Appendix B. Alternatives rejected

See [INTENT.md](./INTENT.md). 트래커 ID 규칙의 대안은 [`261221-tracker-ids`](../261221-tracker-ids/INTENT.md)에 있다.

- **모든 타입이 같은 화면(제목, 속성, 본문, 백링크)** — 사용자가 Capacities에서 불편했던 점이다. 타입마다 중심(본문 또는 연결), 계산 정보, 동작이 다르다.
- **화면 전체를 커스텀 ItemView로 그리기** — 본문을 Obsidian 에디터로 편집할 수 없다. 레이아웃이 MarkdownView 위아래를 채운다.
- **트래커와 같은 레트로 디자인** — 처음에 골랐다가 2026-12-22에 바꿨다. 메타데이터와 연결 영역이 박스로 나뉘어 본문과 따로 놀았다.
- **decision 대체 관계를 이전 결정에 저장(`mnt_superseded_by`)** — 대체 결정을 만들 때 새 결정에 `mnt_supersedes`를 쓰는 것이 자연스럽고 반대 방향은 역방향 링크로 계산한다.
- **Atlas 객체는 ID 없이 제목 = 파일 이름** — 제목이 같은 객체를 구분할 수 없고 트래커와 생성 규칙이 갈라진다.
- **Atlas 화면에서 트래커 필드 편집** — 상태와 우선순위 선택지가 트래커 코드에 있다. 읽기 전용으로 보이고 `트래커에서 열기`로 넘긴다.
- **`@`에서 새 객체 만들기** — 사용자가 생성은 `/`에 두기로 했다.

## Appendix C. Risks

- **Phase 2 DOM 삽입 방식**: Obsidian 내부 DOM 구조에 기대면 업데이트나 다른 플러그인과 충돌할 수 있다. 프로토타입에서 CodeMirror 위젯과 비교해 고른다.
- **Phase 2 속성 패널과 inline title 숨김**: 원래 키를 보려면 소스 모드를 써야 한다. 헤더에 없는 키(예: `tags`)는 헤더 아래에 그대로 보여 준다. 탭 제목, 파일 탐색기, 빠른 전환기는 ID가 붙은 파일 이름을 보인다.
- **Phase 6 타입 변경과 ID**: 타입을 바꾸면 ID가 바뀐다. 볼트 안의 링크는 고쳐지지만 볼트 밖(커밋 메시지, 대화, MCP 기록)에 적힌 이전 ID는 그대로다. 이전 타입의 키는 남아서 새 타입 헤더에 선택지 밖 값으로 보일 수 있다.
- **Phase 6 번호 경쟁**: 트래커와 Atlas가 같은 타입 객체를 거의 동시에 만들면 같은 번호를 계산할 수 있다. 만들기 바로 전에 계산하고 이름이 있으면 다음 번호를 써서 덮어쓰지 않는다.
- **Phase 7 별칭 링크**: 제목을 바꾸면 `renameFile`이 링크 대상은 고치지만 `|<제목>` 별칭은 이전 제목으로 남는다.
- **Phase 7 `@` 충돌**: 다른 플러그인이 `@` 제안을 쓰면 둘 다 뜰 수 있다. Real-surface 확인에서 본다.
- **Phase 4, 5 화면 밀도**: 허브형 화면은 계산 질의가 많다. 볼트가 커지면 그릴 때 느려질 수 있으니 `objectGraph`는 변경된 노트만 다시 계산한다.
- **트래커 상태 값 중복**: Atlas가 트래커 상태 문자열을 따로 안다. 트래커가 상태를 바꾸면 Atlas 질의도 고쳐야 한다.
