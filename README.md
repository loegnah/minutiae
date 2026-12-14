# Minutiae

Obsidian 편의 기능(QoL) 모음. Bun 워크스페이스 모노레포에서 플러그인 3개와 공용 패키지 1개를 빌드한다.

## 플러그인

- **Minutiae Pack** (`apps/pack`, id `minutiae-pack`)
  - **코드 블록 단계별 전체 선택**: 코드 블록 내 `Cmd/Ctrl + A` 입력 시 `내용` → `블록 전체` → `문서 전체` 순으로 선택 확장.
  - **노트 타입 배지**: frontmatter `type` 값을 탐색기·검색·빠른 전환기에 배지로 표시.
  - **표 넓게 보기**: 본문 폭과 작은 표의 원래 너비·위치는 유지하고, 본문보다 넓은 표만 필요한 너비로 확장해 중앙에 표시. 패널보다 큰 표는 표 안에서 가로 스크롤. 읽기 모드와 라이브 프리뷰에서 지원하며, `설정 → Minutiae Pack → Wide tables`에서 즉시 켜거나 끌 수 있음(기본 켜짐). Obsidian의 `읽기 쉬운 줄 길이`가 켜져 있을 때 적용되며, 원본 마크다운은 변경하지 않음.
- **Minutiae Explorer** (`apps/explorer`, id `minutiae-explorer`)
  - **분할 탐색기**: 위에는 폴더만, 아래에는 선택한 폴더(또는 루트)의 파일만 보여준다. `설정 → Minutiae Explorer → Split file explorer`에서 켜거나 끌 수 있음(기본 켜짐).
  - **현재 파일 따라가기**: 활성 파일이 바뀌면 파일 탐색기에서 그 파일을 보여준다. `설정 → Minutiae Explorer → Follow active file`에서 켜거나 끌 수 있음(기본 켜짐).
- **Minutiae Tracker** (`apps/tracker`, id `minutiae-tracker`)
  - **3계층 작업 관리**: 볼트 마크다운 노트와 frontmatter(`type: initiative | project | issue`)로 이니셔티브, 프로젝트, 이슈를 관리한다. 프로젝트와 이슈는 상위 미지정 상태도 허용한다.
  - **이슈·프로젝트 칸반·리스트 뷰 & Display**: 이슈(`backlog`, `todo`, `paused`, `progressing`, `done`, `canceled`)와 프로젝트(`planned`, `paused`, `progressing`, `ongoing`, `completed`, `canceled`) 모두 칸반(드래그앤드롭 상태 이동·순서 정렬)과 리스트 뷰를 제공한다. `Display` 팝오버와 컬럼 숨김 버튼으로 상태를 완전히 숨기거나 다시 표시할 수 있다. 이슈 칸반은 기본으로 각 컬럼 안의 이슈를 프로젝트 헤더 아래에 트리 형태로 묶어 보여 주며(그룹별 접기 지원), `Display → Group by project` 스위치로 끌 수 있다.
  - **Linear 스타일 필터 & 커스텀 뷰**: 속성별 `is` / `is not` 다중 필터 칩(`+ Filter`), `Save as view`, 오른쪽 사이드바 `Views` 섹션에서 커스텀 뷰를 생성·편집·조회할 수 있다. 우클릭 컨텍스트 메뉴로 편집·상태/우선순위 변경·삭제를 바로 실행한다.
  - **전역 및 뷰 내부 키보드 단축키**: 트래커 화면 밖에서도 `Ctrl+Shift+T`(트래커 열기), `Ctrl+Shift+I`(새 이슈), `Ctrl+Shift+P`(새 프로젝트), `Ctrl+Shift+N`(새 이니셔티브), `Ctrl+Shift+V`(새 뷰), `Ctrl+Shift+B`(사이드바)로 바로 실행할 수 있으며 `설정 → 단축키`에서 스코프 이동 커맨드까지 자유롭게 변경할 수 있다. 트래커 뷰 내부에서는 `C`/`Shift+P`/`Shift+I`/`Shift+V`(생성), `V`(칸반↔리스트), `/`(검색), `F`(필터), `D`(Display), `1`~`4`(스코프 이동), `J`/`K`/`H`/`L`(카드·행 탐색), `Enter`/`E`/`O`/`S`/`P`(열기·편집·노트·상태·우선순위), `?`(단축키 안내)를 지원한다.

## 구조

```text
apps/pack/         Minutiae Pack 플러그인 (manifest.json · src/ · styles.css · test/)
apps/explorer/     Minutiae Explorer 플러그인 (manifest.json · src/ · styles.css · test/)
apps/tracker/      Minutiae Tracker 플러그인 (manifest.json · src/ · styles.css · test/)
packages/shared/   @minutiae/shared — 설정 로드·토글 공용 헬퍼 (빌드 때 각 main.js에 번들됨)
theme/             Minutiae 테마
script/            build · deploy · setup
dist/<id>/         빌드 결과물 (플러그인마다 main.js · manifest.json · styles.css)
```

## 새 플러그인 추가

1. `apps/<dir>/manifest.json`에 새 id로 매니페스트를 쓴다.
2. `apps/<dir>/src/main.ts`(필요하면 `settings.ts`, 기능 모듈)를 쓴다. 공용 코드는 `@minutiae/shared`에서 import한다.
3. `apps/<dir>/styles.css`와 `apps/<dir>/test/`를 추가한다.
4. `bun run build`로 `dist/<id>/`에 `main.js`, `manifest.json`, `styles.css`가 생기는지 확인한다.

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

빌드 결과물(`dist/`의 플러그인별 폴더)과 테마(`theme/`)를 볼트 경로로 복사:

```bash
# 배포할 기본 볼트 경로 설정 (.deploy.json 저장)
bun run setup

# 설정된 볼트로 빌드 및 배포 (플러그인 + 테마)
bun run deploy

# 일회성 볼트 지정 배포
bun run deploy work
bun run deploy ~/custom/vault
```
