# Minutiae Tracker 플러그인 추가

- **Problem**: 이 모노레포에 Linear처럼 작업 계층과 이슈 진행 상태를 다루는 독립 Obsidian 플러그인이 필요하다. 이니셔티브, 프로젝트, 이슈 3개 계층과 6개 상태(`backlog`, `todo`, `paused`, `progressing`, `done`, `canceled`), 우선순위, 라벨, 드래그앤드롭 칸반과 리스트 뷰를 지원해야 한다.
- **Direction**: See [PLAN.md](./PLAN.md).

## Options weighed

- **볼트 마크다운 노트 + frontmatter 저장** — Chosen: 각 이니셔티브·프로젝트·이슈를 일반 `.md` 파일로 두면 본문 작성, `[[링크]]`, Obsidian 검색, `minutiae-pack`의 `type` 배지와 자연스럽게 이어진다.
- **단일 JSON 파일 저장** — Rejected: 드래그 정렬과 스키마 변경은 단순하지만 Obsidian 노트 생태계와 분리된다.
- **플러그인 `apps/tracker` (`minutiae-tracker`)** — Chosen: 기존 `minutiae-pack`, `minutiae-explorer`의 접두사 규칙을 따르며 `script/build.ts`와 `script/deploy.ts`가 수정 없이 자동 인식한다.
- **느슨한 1:N 계층(상위 미지정 허용)** — Chosen: 프로젝트는 이니셔티브 없이, 이슈는 프로젝트 없이도 만들 수 있어 빠른 수집(Inbox)과 점진적 정리에 맞는다.
- **엄격한 1:N 또는 M:N 계층** — Rejected: 엄격한 트리는 빠른 이슈 생성을 막고, M:N은 초기 범위 대비 탐색·집계 복잡도가 크다.
- **통합 워크스페이스 `ItemView` (`All Issues` / `Initiatives` / `Projects` + Kanban/List 토글)** — Chosen: 탭 하나로 3개 계층을 드릴다운하고 선택한 범위의 이슈를 칸반과 리스트로 전환해 볼 수 있다.
- **단일 이슈 보드 + 드롭다운 필터만 제공** — Rejected: 이니셔티브와 프로젝트 계층의 개요와 진행 현황을 확인하기 어렵다.
- **ID 기반 상위 참조(`INI-1`, `PRJ-1`, `ISS-1`) + wikilink/제목 폴백** — Chosen: 노트 파일 이름을 바꾸거나 폴더를 옮겨도 소속 관계가 깨지지 않는다. 사람이 직접 `[[프로젝트명]]`으로 적은 노트도 경계 파서에서 해소한다.
- **칸반 컬럼 간 상태 이동 + 같은 컬럼 내 드래그 정렬(`order` 필드)** — Chosen: 상태 이동과 우선 배치 모두 frontmatter 숫자 필드 `order` 하나로 일관되게 저장할 수 있다.
- **의존성 없는 순수 TypeScript + Obsidian DOM** — Chosen: 기존 `apps/pack`, `apps/explorer`와 같은 스택을 유지해 `package.json`에 UI 프레임워크 의존성을 늘리지 않는다. 도메인·쿼리·저장소 로직을 순수 모듈로 분리해 단위 테스트 범위를 넓힌다.

## Open questions

- 없음. Round 1에서 핵심 5개 축을 합의했고, Round 2 세부 설계(폴더·frontmatter 규약, `order` 기반 정렬, UI 스택)는 Agent Mode 기본값으로 확정했다.
