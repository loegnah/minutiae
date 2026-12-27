# Atlas Key 타입 추가

- **Problem**: 서비스별 API key, 아이디·비밀번호, OAuth 로그인, `.env` 값을 Atlas 객체로 한곳에 모으고 빠르게 추가·복사할 수 있는 타입이 없다.
- **Direction**: See [PLAN.md](./PLAN.md).

## 확인한 사실

- 객체 타입 레지스트리는 `packages/shared/src/objectTypes.ts`의 `MINUTIAE_OBJECT_TYPES` 하나다. 타입 외형은 `packages/shared/src/typeLooks.ts`, 검색 한글 이름은 `apps/search/src/typeFilter.ts`가 참조한다.
- Atlas 스키마는 `apps/atlas/src/schema.ts`, 홈·사이드바 그룹은 `apps/atlas/src/home/nav.ts`(`Records`, `Work`, `Directory`), 상세 레이아웃은 `apps/atlas/src/page/layouts/index.ts`, 인덱스는 `apps/atlas/src/home/indexes/index.ts`에 등록한다.
- `ObjectIndex`는 모든 객체의 `frontmatter`를 메모리에 유지하고(`apps/atlas/src/objectIndex.ts`), `ObjectGraph`는 `metadataCache.frontmatterLinks`와 본문 링크를 인덱싱한다(`apps/atlas/src/objectGraph.ts`).
- `packages/shared/src/atlasApi.ts`의 `ATLAS_ENTITY_TYPES`는 트래커 비공유 Atlas 타입을 전부 `AtlasApi`와 Minutiae Server(MCP)·CLI에 노출한다. `secrets/` 하위 폴더의 노트는 API에서 제외된다.
- 노트 생성 모달(`apps/atlas/src/dialogs.ts`)과 페이지 헤더(`apps/atlas/src/page/secretToggle.ts`)는 `secrets/` 폴더 이동을 지원한다.
- Atlas 페이지는 `.metadata-container`를 CSS로 숨기고(`apps/atlas/styles.css`), `collapseBody: true`로 본문 에디터를 숨길 수 있다.
- Minutiae Tracker는 `MarkdownRenderer.render`로 마크다운 보기와 내부 링크 클릭을 렌더링한다(`apps/tracker/src/view.ts`).

## Options weighed

- **저장 위치: 평평한 Frontmatter + 본문 코드블럭 + 원문 숨김 + `MarkdownRenderer` 전환 메모(안 A)** — Chosen: 긴 `.env`와 비밀값이 frontmatter나 `ObjectIndex` 메모리에 올라가지 않고, 플러그인을 꺼도 마크다운으로 읽힌다. 본문 에디터를 숨겨 중복 노출을 없애고, 자유 메모는 평소 Obsidian 서식으로 렌더링하고 클릭 시 편집한다.
- **저장 위치: Frontmatter 전부 저장(안 C)** — Rejected: 중첩 YAML과 긴 `.env`가 frontmatter와 `metadataCache`에 상주하고 기존 Atlas의 평평한 frontmatter 원칙과 어긋난다.
- **저장 위치: 본문 코드블럭 + CM6 확장으로 코드블럭만 숨기기(안 B)** — Rejected: `Decoration.replace`와 `TransactionFilter`로 숨긴 영역 삭제를 방어해야 해 유지보수 위험이 크다.
- **보안 기본값: 생성 시 `Secret` 기본 ON + `AtlasApi`(MCP·CLI)에서 `key` 타입 제외** — Chosen: 실수로 Secret을 꺼도 키와 비밀번호가 AI·MCP로 나가지 않는다.
- **아이디·비밀번호 재사용: 다른 `Key` 노트의 계정을 선택해 복사 채움** — Chosen: OAuth 공유는 `mnt_oauth` 링크로 해결하고, 일반 계정은 기존 값을 선택해 독립 편집한다.
- **OAuth 연결 대상: `Key` 타입 다중 wikilink(`mnt_oauth`)** — Chosen: 피커에 이슈·미팅이 섞이지 않고 Obsidian 백링크·그래프·이름 변경 추적이 그대로 동작한다.
- **마스킹 UX: 비밀번호·API key 기본 마스킹 + 포커스 시 자동 해제, `.env` 값 가리기 토글 + 포커스 시 자동 해제** — Chosen: 일상 열람 시 비밀을 가리면서 클릭·편집 마찰을 없앤다.
- **사이드바·홈 그룹 위치: `Directory` 그룹 아래** — Chosen: 기존 3그룹 구조를 유지하며 `Tool` 아래에 둔다.

## Open questions

- 없음. 모든 설계 결정은 [PLAN.md](./PLAN.md)로 확정했다.
