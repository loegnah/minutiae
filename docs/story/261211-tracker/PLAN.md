# Minutiae Tracker 플러그인 구현

- **Goal**: `apps/tracker`(id `minutiae-tracker`)에 Linear 스타일 작업 추적 플러그인을 독립 앱으로 추가한다. 볼트의 마크다운 노트와 frontmatter를 데이터 원천으로 삼아 `Initiative -> Project -> Issue` 3개 계층, 6개 상태(`backlog`, `todo`, `paused`, `progressing`, `done`, `canceled`), 5단계 우선순위, 다중 라벨, 드래그앤드롭 칸반과 리스트 뷰를 제공한다.
- **Success criteria**:
  - `bun run build`로 `dist/minutiae-tracker/`에 `main.js`, `manifest.json`, `styles.css`가 생성되고 `main.js`에 `@minutiae/shared` `require`가 남지 않는다.
  - `bun run lint`, `bun run typecheck`, `bun test`가 모두 통과한다.
  - 모델·쿼리·저장소 단위 테스트가 3개 계층 파싱, 6개 상태, 5단계 우선순위, 다중 라벨, 스코프 집계, 칸반 드래그앤드롭 상태 이동과 정렬, 파일 이름 변경 내성, 임시 볼트 배포를 검증한다.
  - DOM 기반 상호작용 검증에서 칸반 보드 드래그앤드롭(컬럼 이동과 컬럼 내 재정렬), 리스트 뷰 전환, 필터링, 엔티티 생성이 저장소에 반영되는 것을 확인한다.
- **Out of scope**: 사이클(Sprint), 로드맵 타임라인, 외부 Linear API 양방향 동기화, 하위 이슈(Sub-issue), 담당자(Assignee) 멀티유저 기능, 공식 스토어 배포.
- **Phase order & dependencies**: Phase 1 (도메인 모델·쿼리) -> Phase 2 (볼트 저장소 어댑터) -> Phase 3 (워크스페이스 뷰·칸반 DnD·모달·플러그인 진입점) -> Phase 4 (문서 갱신 및 최종 검증).

목표 구조:

```text
apps/tracker/
  manifest.json          id minutiae-tracker, name Minutiae Tracker
  styles.css             Obsidian 테마 변수 기반 스타일
  src/
    model.ts             도메인 타입, 6상태·5우선순위 상수, frontmatter 파싱, ID 생성, 라벨 색상
    query.ts             필터링, 스코프 해소, 그룹핑, 정렬, 집계, DnD order 계산
    store.ts             VaultAdapter 경계, 스캔/인덱스, CRUD, processFrontMatter 갱신
    modal.ts             Initiative/Project/Issue 생성·편집 모달, 라벨 자동완성
    view.ts              TrackerView (ItemView): 사이드바 내비게이션, 칸반(DnD), 리스트, 필터 바
    settings.ts          TrackerSettings (rootFolder, issuePrefix, defaultViewMode, labelColors), SettingTab
    main.ts              Plugin 수명주기, 리본 아이콘, 명령어, ItemView 등록
  test/
    model.test.ts        파싱·정규화·ID 생성·링크 폴백 테스트
    query.test.ts        필터·스코프·집계·DnD order 계산 테스트
    store.test.ts        인메모리 VaultAdapter 기반 CRUD·드래그 이동·외부 변경 동기화 테스트
    view.test.ts         DOM 어댑터 기반 칸반 DnD·리스트·필터·스코프 전환 상호작용 테스트
```

## Phase 1: 도메인 모델과 쿼리 모듈 작성

- **Depends on**: None
- **Files**:
  - [x] Create `apps/tracker/manifest.json`
  - [x] Create `apps/tracker/src/model.ts`
  - [x] Create `apps/tracker/src/query.ts`
  - [x] Create `apps/tracker/test/model.test.ts`
  - [x] Create `apps/tracker/test/query.test.ts`
- **Changes**:
  - [x] `model.ts`에 `ISSUE_STATUSES`(`backlog`, `todo`, `paused`, `progressing`, `done`, `canceled`), `ISSUE_PRIORITIES`(`none`, `urgent`, `high`, `medium`, `low`), `Initiative`/`Project`/`Issue` 타입, frontmatter 파싱·정규화, `nextEntityId`, 파일명 정리, 라벨 색상 결정 함수를 작성한다.
  - [x] `query.ts`에 스코프(`all`, `initiative`, `project`, `unassigned`) 해소, 필터(검색어·상태·우선순위·라벨·프로젝트), 상태별 칸반 그룹핑, 정렬, 이니셔티브/프로젝트별 진행률 집계, `computeDropOrder`와 `rebalanceColumnOrders`를 작성한다.
  - [x] `model.test.ts`, `query.test.ts`로 경계값(잘못된 상태/우선순위, wikilink 상위 참조, 좁은 `order` 간격 재정규화, 미배정 이슈 스코프)을 검증한다.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint && bun run typecheck && bun test apps/tracker/test/model.test.ts apps/tracker/test/query.test.ts`
  - [x] Real-surface check: `bun test` 전체가 0 실패로 통과한다.
- **You see**: 도메인·쿼리 단위 테스트가 전부 통과하고 타입·린트 오류가 없다.
- **Notes**: `query.ts`에서는 `computeDropOrder`와 재정규화를 `computeKanbanDrop` 단일 순수 함수로 합쳐 호출자가 1회 호출로 이동·재정규화 목록을 받도록 단순화했다.

## Phase 2: 볼트 저장소와 CRUD 어댑터 작성

- **Depends on**: Phase 1
- **Files**:
  - [x] Create `apps/tracker/src/store.ts`
  - [x] Create `apps/tracker/test/store.test.ts`
- **Changes**:
  - [x] Obsidian `Vault`/`MetadataCache`/`FileManager`를 얇은 `TrackerVaultAdapter` 인터페이스로 감싸고, 실제 Obsidian 구현(`createObsidianVaultAdapter`)과 순수 저장소 클래스(`TrackerStore`)를 분리한다.
  - [x] `rootFolder` 범위(빈 문자열이면 볼트 전체)에서 `type: initiative | project | issue` 노트를 읽어 인덱스를 만들고, `createInitiative`, `createProject`, `createIssue`, `updateIssue`, `updateProject`, `updateInitiative`, `moveIssue`(상태 이동 + 컬럼 내 `order` 변경 및 필요 시 재정규화), `deleteEntity`를 구현한다.
  - [x] 기존 파일의 본문 마크다운과 알 수 없는 frontmatter 키를 유지하면서 `processFrontMatter`로 필요한 필드만 갱신한다. 파일 이름 변경 뒤에도 ID 기반 참조가 유지되는지 검증한다.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint && bun run typecheck && bun test apps/tracker/test/store.test.ts`
  - [x] Real-surface check: 인메모리 볼트 어댑터에서 이니셔티브 -> 프로젝트 -> 이슈 생성, 칸반 이동/재정렬, 라벨·우선순위 수정, 노트 리네임 뒤 스코프 조회까지 시나리오 테스트가 통과한다.
- **You see**: 저장소 CRUD와 frontmatter 왕복 테스트가 모두 통과한다.
- **Notes**: `store.ts`가 `bun test`에서 직접 import되도록 `"obsidian"`은 `import type`만 사용하고 경로 정규화(`normalizeVaultPath`)를 순수 함수로 구현했다. 삭제는 `app.fileManager.trashFile`을 사용한다.

## Phase 3: 워크스페이스 UI, 칸반 DnD, 모달, 플러그인 진입점 작성

- **Depends on**: Phase 2
- **Files**:
  - [x] Create `apps/tracker/src/settings.ts`
  - [x] Create `apps/tracker/src/modal.ts`
  - [x] Create `apps/tracker/src/workspace.ts`
  - [x] Create `apps/tracker/src/view.ts`
  - [x] Create `apps/tracker/src/main.ts`
  - [x] Create `apps/tracker/styles.css`
  - [x] Create `apps/tracker/test/view.test.ts`
- **Changes**:
  - [x] `settings.ts`에 `TrackerSettings`(`rootFolder`, `issuePrefix`, `defaultViewMode`, `labelColors`)와 설정 탭을 구현한다. `@minutiae/shared`의 `loadSettings`를 사용한다.
  - [x] `modal.ts`에 이니셔티브·프로젝트·이슈 생성/편집 모달과 라벨 칩·자동완성 입력기를 구현한다.
  - [x] `workspace.ts`와 `view.ts`에 `TrackerView`(`ItemView`)와 순수 DOM 렌더러(`TrackerWorkspace`)를 분리해 구현한다. 좌측 내비게이션(`All Issues`, `Inbox`, `Initiatives`, `Projects`), 상단 툴바(검색, 우선순위/라벨/프로젝트 필터, Kanban/List 전환, 새 엔티티 버튼), 이니셔티브/프로젝트 개요 카드, 6컬럼 칸반 보드(HTML5 dragstart/dragover/drop으로 상태 이동과 컬럼 내 순서 변경, 빠른 추가 버튼), 리스트 뷰(상태·우선순위 인라인 변경, 라벨·프로젝트 표시, 노트 열기)를 제공한다.
  - [x] `main.ts`에 `ItemView` 등록, 리본 아이콘, 명령어(`Open Minutiae Tracker`, `Create tracker issue`, `Create tracker project`, `Create tracker initiative`), 볼트/메타데이터 변경 구독(디바운스 리프레시)을 연결한다.
  - [x] `styles.css`에 Obsidian 테마 변수(`--background-*`, `--text-*`, `--interactive-accent`, `--background-modifier-border`) 기반 스타일과 칸반 드롭 인디케이터, 상태·우선순위·라벨 배지 스타일을 작성한다.
  - [x] `view.test.ts`에서 실제 DOM 렌더러를 구동해 칸반 드래그앤드롭, 리스트 전환, 스코프 전환, 필터링을 검증한다.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint && bun run typecheck && bun test && bun run build`
  - [x] Real-surface check: `ls dist/minutiae-tracker/`에 `main.js`, `manifest.json`, `styles.css`가 있고, `grep -c '@minutiae/shared' dist/minutiae-tracker/main.js`가 `0`이다. 임시 폴더로 `bun run deploy <abs-temp-dir>`를 실행해 `.obsidian/plugins/minutiae-tracker/` 배포를 확인한 뒤 임시 폴더를 지운다.
- **You see**: `dist/minutiae-tracker/` 빌드가 성공하고 단위·DOM 상호작용·임시 배포 검증이 전부 통과한다.
- **Notes**: 순수 DOM 컨트롤러를 `workspace.ts`로 분리해 `bun test`가 `obsidian` 런타임 없이 실제 DOM 이벤트와 DnD를 검증하도록 구성했다. 또한 프로젝트·필터 스코프 안에서의 칸반 재정렬이 전체 컬럼 인덱스와 어긋나지 않도록 `moveIssue`에 `beforeIssueId`/`afterIssueId` 기준 배치를 추가했다.

## Phase 4: 문서 갱신과 최종 리뷰

- **Depends on**: Phase 3
- **Files**:
  - [x] Edit `README.md`
  - [x] Edit `docs/INDEX.md`
  - [x] Create `docs/story/261211-tracker/REVIEW.md`
- **Changes**:
  - [x] `README.md`에 `Minutiae Tracker`(`apps/tracker`, id `minutiae-tracker`) 기능과 폴더 구조를 반영한다.
  - [x] 전체 변경 사항을 읽기 전용으로 리뷰(`action/review`)하고 결과를 반영한 뒤 `docs/story/261211-tracker/REVIEW.md`를 작성하고 `docs/INDEX.md` 상태를 `Done`으로 바꾼다.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint && bun run typecheck && bun test && bun run build`
  - [x] Real-surface check: `bunx oxfmt --check README.md docs` 통과 및 `git status`에 임시 파일이 남지 않는다.
- **You see**: 문서와 빌드·테스트가 일치하고 최종 리뷰와 `REVIEW.md`가 완료된다.
- **Notes**: 리뷰어 지적 사항 7건(P1 모달 `Cmd/Ctrl+Enter` 중복 제출 및 단발 제출 가드, P2 칸반 `.minutiae-tracker-kanban` 가로·컬럼 스크롤 보존, P2 라벨 입력기 IME 조합 가드, P2 삭제된 라벨·프로젝트 필터 자동 정리, P3 `manifest.json` `minAppVersion` 1.6.6 상향, P3 미해소 상위 참조 보존, P3 모달 Open note 오류 처리)을 모두 수정하고 회귀 테스트 4건과 임시 볼트 배포를 최종 번들 기준으로 재검증했다.

## Appendix A. Prototype evidence

- `script/build.ts`와 `script/deploy.ts`는 `apps/*/manifest.json`의 `id`를 읽어 자동으로 `dist/<id>/`를 빌드하고 `.obsidian/plugins/<id>/`로 배포함을 소스 확인으로 검증했다(`script/build.ts:25-40`, `script/deploy.ts:37-59`).
- `apps/pack/src/noteType.ts:3`이 frontmatter `type` 속성을 읽어 배지를 표시하므로 `type: initiative | project | issue` 스키마가 기존 플러그인과 호환됨을 확인했다.
- Obsidian 타입 선언(`node_modules/obsidian/obsidian.d.ts:2954,3590,4606,5689`)에서 `fileManager.processFrontMatter`, `ItemView`, `normalizePath`, `setIcon` 시그니처를 확인했다.

## Appendix B. Alternatives rejected

See [INTENT.md](./INTENT.md).

## Appendix C. Risks

- **Obsidian 실앱 런타임 미실행 (Phase 3)**: 이 환경에는 실행 중인 Obsidian 데스크톱 앱이 없어 `ItemView`와 실제 드래그 제스처의 픽셀 렌더링은 DOM 시뮬레이션 테스트와 번들 검증으로 대체한다. 실제 볼트 배포 뒤 UI 확인이 필요하다.
- **외부 수동 편집 frontmatter 편차 (Phase 1–2)**: 사용자가 마크다운 파일의 `status`, `priority`, `labels`, `project`를 직접 수정할 때 대소문자·문자열·wikilink 형태가 섞일 수 있다. `model.ts` 경계 파서에서 안전하게 정규화하고 알 수 없는 값은 기본값으로 폴백한다.
- **대량 파일 스캔 및 연속 수정 이벤트 (Phase 2–3)**: `metadataCache.on("changed")`와 `vault` 이벤트가 연달아 들어올 수 있다. `rootFolder` 스코프 필터와 짧은 디바운스(120ms)로 불필요한 전체 리렌더를 막는다.
