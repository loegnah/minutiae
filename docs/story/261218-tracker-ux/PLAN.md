# Tracker UX/UI 개선 (PRJ-12 todo 이슈 5건)

- **Goal**: PRJ-12 `minutiae: Tracker UX/UI 개선`의 todo 이슈 5건(ISS-13, ISS-14, ISS-8, ISS-12, ISS-15)을 트래커 플러그인에 반영한다. 이슈마다 커밋 1개.
- **Success criteria**: 이슈마다 동작을 덮는 테스트가 추가되고, `bunx tsc --noEmit`, `bun test`, `bun run lint`가 통과한 상태로 이슈별 커밋이 남는다.
- **Out of scope**: Obsidian 볼트 배포(`bun run deploy`), 트래커 노트의 이슈 상태 변경, 이슈 범위 밖 리팩터링.
- **Phase order & dependencies**: Phase 1 (ISS-13) -> Phase 2 (ISS-14) -> Phase 3 (ISS-8) -> Phase 4 (ISS-12, ISS-8 모달 재사용) -> Phase 5 (ISS-15, `workspace.ts` 구조 변경이라 마지막). 같은 작업 트리를 쓰므로 순차 진행한다.

## Phase 1: 새 이슈 기본 상태를 backlog로

- **Depends on**: None
- **Files**:
  - [x] Edit `apps/tracker/src/modal.ts` (`IssueModal` 기본 상태)
- **Changes**:
  - [x] 상태를 지정하지 않은 새 이슈 생성 시 기본 상태가 `todo`에서 `backlog`로 바뀐다. 칸반 컬럼의 `+` 버튼처럼 상태를 명시하는 경로는 그대로 둔다.
- **Verification gate** (must pass before advancing):
  - [x] Static & unit check: `bunx tsc --noEmit && bun test && bun run lint`
  - [x] Real-surface check: 기본 상태를 단언하는 테스트
- **You see**: 사이드바나 명령으로 새 이슈 모달을 열면 상태 선택이 `Backlog`.
- **Notes**: 커밋 `6c777ea`. `store.createIssue`는 이미 backlog 기본값이었고, 모달과 저장소가 `DEFAULT_NEW_ISSUE_STATUS`(`model.ts`)를 공유하게 했다. `test/modal.test.ts` 신규.

## Phase 2: 프로젝트 카드 상단 ID 옆에 이니셔티브 표시

- **Depends on**: Phase 1
- **Files**:
  - [x] Edit `apps/tracker/src/workspace.ts`, `apps/tracker/styles.css`
- **Changes**:
  - [x] 프로젝트 카드에서 이니셔티브 표시를 카드 상단 ID 필드 옆으로 옮긴다.
- **Verification gate** (must pass before advancing):
  - [x] Static & unit check: `bunx tsc --noEmit && bun test && bun run lint`
  - [x] Real-surface check: 카드 상단 행에 ID와 이니셔티브가 함께 렌더링되는 DOM 테스트
- **You see**: 프로젝트 보드 카드 첫 줄에 `PRJ-12 · minutiae`.
- **Notes**: 커밋 `7157768`. 프로젝트 리스트 행은 이미 오른쪽 메타 영역에 이니셔티브를 보여 주므로 그대로 두었다. 한 줄 말줄임은 CSS로만 확인했고 볼트 화면 확인은 안 했다.

## Phase 3: 이슈 모달 프로젝트 선택에 검색과 프로젝트 정보 표시

- **Depends on**: Phase 2
- **Files**:
  - [x] Edit `apps/tracker/src/modal.ts`, `apps/tracker/styles.css`
- **Changes**:
  - [x] `IssueModal`의 프로젝트 선택을 검색 가능한 선택기로 바꾸고, 각 후보에 프로젝트 ID·상태·이니셔티브를 함께 보여 준다.
- **Verification gate** (must pass before advancing):
  - [x] Static & unit check: `bunx tsc --noEmit && bun test && bun run lint`
  - [x] Real-surface check: 검색어로 후보가 걸러지고 선택한 프로젝트로 이슈가 생성되는 테스트
- **You see**: 이슈 모달에서 프로젝트 이름 일부를 입력하면 후보가 걸러지고 상태·이니셔티브가 보인다.
- **Notes**: 커밋 `93f412e`. Obsidian `AbstractInputSuggest`로 구현해 방향키·Enter·Esc는 Obsidian 팝오버가 처리한다(테스트는 mock이라 이 키 처리는 미검증). 후보 순서는 progressing → ongoing → paused → planned → completed → canceled. 리뷰 후 `be420a9`: 포커스 시 첫 행이 "No project"라 Enter 한 번에 프로젝트 연결이 풀리던 문제를 현재 선택을 첫 행으로 두어 수정.

## Phase 4: 이슈 뷰에 대기 중인 프로젝트 목록

- **Depends on**: Phase 3
- **Files**:
  - [x] Edit `apps/tracker/src/query.ts`, `apps/tracker/src/workspace.ts`, `apps/tracker/styles.css`
- **Changes**:
  - [x] 대기 프로젝트 = 상태가 progressing/ongoing/paused이면서 열린 이슈(todo/progressing)가 없는 프로젝트. 이슈 보드 범위 안에서 계산하는 순수 함수.
  - [x] 이슈 뷰에 대기 프로젝트 목록(프로젝트 이름 + 프로젝트 상태)을 보여 주고, 항목을 클릭하면 그 프로젝트가 지정된 이슈 생성 모달을 연다.
- **Verification gate** (must pass before advancing):
  - [x] Static & unit check: `bunx tsc --noEmit && bun test && bun run lint`
  - [x] Real-surface check: 대기 판정 단위 테스트와, 클릭 시 `onCreateIssue({ projectId })`가 호출되는 DOM 테스트
- **You see**: 열린 이슈가 없는 진행 중 프로젝트가 이슈 뷰 목록에 상태와 함께 나오고, 클릭하면 해당 프로젝트로 이슈 생성 모달이 열린다.
- **Notes**: 커밋 `6151ef7`. `getWaitingProjects`(`query.ts`)와 이슈 보드 위 한 줄 가로 스크롤 띠. All Issues 범위에서만 보이고, 저장한 커스텀 뷰와 보드 필터는 띠에 반영되지 않는다. 리뷰 후 `3777eb6`: 띠 클릭이 ISS-13 기본값(backlog)으로 이슈를 만들어 프로젝트가 띠에 남던 문제를 `status: "todo"`로 수정하고, 도달 불가한 이니셔티브 분기를 삭제.

## Phase 5: 트래커 내부 탭

- **Depends on**: Phase 4
- **Files**:
  - [x] Edit `apps/tracker/src/workspace.ts`, `apps/tracker/src/view.ts`, `apps/tracker/src/settings.ts` 또는 뷰 상태, `apps/tracker/styles.css`
- **Changes**:
  - [x] 트래커 뷰 안에 탭 바를 두고 여러 범위(All Issues, 프로젝트, 이니셔티브, 커스텀 뷰 등)를 탭으로 열어 전환한다. 탭 열기·닫기·전환을 지원한다.
  - [x] 열린 탭과 활성 탭이 저장되어 재시작 후에도 복원된다.
- **Verification gate** (must pass before advancing):
  - [x] Static & unit check: `bunx tsc --noEmit && bun test && bun run lint`
  - [x] Real-surface check: 탭 열기·전환·닫기와 저장된 상태 복원을 다루는 테스트
- **You see**: 트래커 상단 탭 바에서 여러 범위를 오가며, 재시작 후에도 같은 탭이 열려 있다.
- **Notes**: 커밋 `35ceafa`. 순수 탭 모델 `tabs.ts`, 탭 바 DOM `tabBar.ts`, 저장은 `settings.tabs`. 사이드바·드릴다운은 활성 탭을 바꾸고 Cmd/Ctrl-클릭은 새 탭(같은 범위 탭이 있으면 그 탭으로 이동), 가운데 클릭은 닫기, `]`/`[`는 다음·이전 탭. 프로젝트 칸반 카드와 이슈 카드의 Cmd-클릭은 기존대로 노트를 연다(후속 커밋 `9b6fb76`에서 모두 새 탭으로 통일, 이슈 카드는 일반 클릭과 같은 편집 모달). 후속 `872da90`: Cmd/Ctrl+W로 활성 탭 닫기(탭이 하나면 Obsidian 기본 동작으로 트래커 창 닫기). 후속 `8892f66`: 탭별 뒤로·앞으로 기록(최대 50, 탭과 함께 저장), Cmd/Ctrl+[ / ]와 탭 바 왼쪽 버튼. 후속 `a87a13a`: 프로젝트 카드 첫 줄을 이니셔티브(아이콘 없음) · ID 순서로 변경. 후속 `53ec0b3`: Cmd/Ctrl+Shift+[ / ]로 트래커 탭 이동. 후속 `f33110d`: 탭 고정(우클릭 Pin/Unpin, 고정 탭은 닫히지 않고 이동은 다른 탭으로). 리뷰 후 `8c70234`: 같은 범위 탭이 둘일 때 재시작하면 활성 탭이 사라지던 문제(로드 시 범위 중복 제거 삭제)와, 메타데이터 인덱싱 전에 탭을 정리·저장해 유효한 탭을 잃을 수 있던 문제(`whenMetadataCacheSettled` 이후 정리)를 수정.

## Appendix B. Alternatives rejected

- ISS-12 "대기 프로젝트"를 planned 상태나 미완료 전체로 보는 해석: 사용자가 "열린 이슈가 없는 진행 중 프로젝트"를 선택했다.
- ISS-15를 Obsidian leaf 여러 개로 여는 방식: 사용자가 트래커 내부 탭 바를 선택했다.
- 이슈별 병렬 worker: ISS-8/12/15가 `modal.ts`·`workspace.ts`를 공유해 충돌하므로 순차로 진행한다.

## Appendix C. Risks

- Phase 5는 `workspace.ts`(3.6k줄)의 범위 상태 관리 구조를 바꾼다. 사이드바 동기화(`sidebarSync.ts`)와 키보드 단축키가 활성 범위를 전제로 하므로 회귀 가능성이 가장 크다.
