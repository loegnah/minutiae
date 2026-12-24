# Minutiae Tracker 플러그인 구현

- **Finished**: 2026-12-11
- **Status**: Done
- **Result**: `apps/tracker`(id `minutiae-tracker`)에 3계층(`Initiative -> Project -> Issue`), 6상태(`backlog`, `todo`, `paused`, `progressing`, `done`, `canceled`), 5단계 우선순위, 다중 라벨, 드래그앤드롭 칸반과 리스트 뷰를 구현했다. `bun run lint`, `bun run typecheck`, `bun test`(59 pass), `bun run build`, 최종 번들 임시 볼트 배포로 검증했다.

## What went differently than expected

- `store.ts`와 `workspace.ts`를 `bun test`에서 직접 테스트하려니 `"obsidian"` 패키지가 런타임에 없어 값 import가 불가능했다. `store.ts`는 `import type`만 쓰고 경로 정규화를 순수 함수로 구현했고, DOM 워크스페이스를 `workspace.ts`로 분리해 `view.ts`(`ItemView`)와 경계를 나눴다.
- 프로젝트 스코프나 필터가 적용된 칸반 컬럼에서 드래그앤드롭으로 순서를 바꿀 때 화면 인덱스만 넘기면 전체 컬럼 기준 위치와 어긋나는 문제를 구현 중 발견했다. `moveIssue`가 `beforeIssueId`와 `afterIssueId` 기준 배치를 받도록 바꿔 해결했다.
- `vault.on("create")`로 즉시 새로고침을 걸면 `metadataCache`가 새 노트의 frontmatter를 파싱하기 전에 낙관적 상태를 덮어쓸 위험이 있어 `metadataCache.on("changed")`, `vault.on("delete")`, `vault.on("rename")`만 구독하도록 조정했다.
- 1차 리뷰에서 모달 `Cmd/Ctrl+Enter` 중복 제출(P1), 칸반 가로 스크롤 초기화(P2), 라벨 입력 IME 가드 누락(P2), 삭제된 라벨·프로젝트 필터 잔존(P2), `minAppVersion` 불일치(P3), 미해소 상위 참조 삭제(P3), 모달 Open note 미처리 거부(P3) 7건이 확인돼 전부 수정하고 회귀 테스트 4건을 추가했다.
- 2차 리뷰에서 `renderKanban`의 컬럼 `scrollTop` 복원이 `appendChild(board)` 전에 실행돼 Chromium에서 무시되는 P2 결함이 확인돼 DOM 부착 뒤 복원하도록 고치고 `MockElement`도 미부착 노드의 스크롤 쓰기를 무시하게 강화했다.

## Insights

- `script/build.ts`와 `script/deploy.ts`는 `apps/<dir>/manifest.json`만 추가하면 수정 없이 새 플러그인을 자동 빌드·배포한다.
- Obsidian 플러그인 UI를 `ItemView` 래퍼(`view.ts`)와 순수 DOM 컨트롤러(`workspace.ts`)로 나누면 UI 프레임워크 의존성 없이도 `bun test`에서 실제 드래그앤드롭과 필터 상호작용을 검증할 수 있다.
- 칸반 드래그 정렬에 `order` 숫자 필드와 `computeKanbanDrop`(중간값 계산 + 좁은 간격 시 컬럼 재정규화)을 조합하면 일반적인 드래그에서 마크다운 파일 1개만 수정된다.

## Watch out next time

- `bun test` 대상 모듈에는 `"obsidian"` 런타임 값 import를 두지 않는다(`import type`만 허용).
- 필터링되거나 부분 스코프로 잘린 목록에서 드래그 재정렬을 구현할 때는 표시 인덱스가 아니라 인접 엔티티 ID(`beforeIssueId` / `afterIssueId`)를 기준으로 저장소 위치를 계산한다.
- Obsidian 실앱 런타임과 테마별 시각 렌더링은 이 환경에서 직접 실행할 수 없으므로 볼트 배포 뒤 확인해야 한다.

## Follow-up

- 실제 Obsidian 볼트에 `bun run deploy`로 배포해 `Minutiae Tracker` 플러그인을 켜고 다크·라이트 테마 스타일과 실제 마우스 드래그앤드롭 동작을 확인한다.

## Related Docs

- [`./INTENT.md`](./INTENT.md) — 문제 정의와 검토한 대안
- [`./PLAN.md`](./PLAN.md) — 단계별 구현 계획과 검증 기록
- [`../../../README.md`](../../../README.md) — 플러그인 목록
- [`../../guide/development.md`](../../guide/development.md) — 구조 설명

## 2026-12-11 — 프로젝트 칸반·상태·우클릭 컨텍스트 메뉴 개선

- 프로젝트 상태를 `planned`, `paused`, `progressing`, `ongoing`, `completed`, `canceled` 6종으로 변경했다. 기존 `active`는 `progressing`, 수동 입력 `always`는 `ongoing`으로 경계 파서에서 자동 매핑한다.
- 프로젝트 뷰(`Projects`)에도 칸반 보드(6개 상태 컬럼, 드래그앤드롭 상태 이동·순서 정렬)와 리스트 뷰 전환, 검색·이니셔티브 필터를 추가했다. `Project` 엔티티에 `order` 필드를 추가하고 `store.moveProject`로 frontmatter에 반영한다.
- 이슈·프로젝트·이니셔티브 카드, 리스트 행, 사이드바 항목에서 우클릭 시 Obsidian 네이티브 `Menu` 컨텍스트 메뉴(편집, 노트 열기, 하위 항목 생성, 상태·우선순위 변경, 삭제)를 열도록 연결했다.

## 2026-12-11 — 오른쪽 독 사이드바 분리 및 UI 정리

- 내장 사이드바를 `TrackerSidebarView`(`minutiae-tracker-sidebar-view`)로 분리해 Obsidian 오른쪽 사이드바 영역(`getRightLeaf(false)`)에 표시한다. 메인 `TrackerView`를 열거나 해당 탭으로 전환하면 오른쪽 사이드바도 자동으로 함께 활성화되고 공유 스코프가 동기화된다.
- 이슈·프로젝트 카드, 리스트 행, 헤더의 `↗`(Open note) 버튼을 모두 제거했다(노트 열기는 우클릭 메뉴와 편집 모달에서만 제공한다).
- Obsidian 기본 버튼 높이(`32px`)와 그림자가 뱃지·필 버튼에 적용되던 문제를 막기 위해 트래커 내부 버튼에 `height: auto; min-height: 0; box-shadow: none;` 리셋을 추가하고 상하·좌우 패딩을 줄였다.

## 2026-12-11 — 상태 표시 토글, Linear 스타일 필터, 커스텀 뷰 추가

- `Display` 팝오버와 칸반 컬럼 숨김(`−`) 버튼으로 이슈·프로젝트 상태를 세로 접힘 없이 완전히 숨기고 다시 켤 수 있게 했다(기본 뷰 숨김 상태와 커스텀 뷰별 숨김 상태 모두 설정에 영구 저장).
- 기존 단일 드롭다운 필터를 Linear 스타일의 `+ Filter` 팝오버와 인라인 필터 칩(`is` / `is not` 토글, 다중 값 선택, 칩별 제거)으로 개편했다(이슈: 상태·우선순위·라벨·프로젝트·이니셔티브, 프로젝트: 상태·이니셔티브).
- 커스텀 뷰(`SavedView`)를 추가해 `CustomViewModal` 또는 툴바의 `Save as view`로 뷰를 정의하고 오른쪽 사이드바 `Views` 섹션에서 개수 배지와 함께 조회·편집·복제·삭제할 수 있게 했다.
