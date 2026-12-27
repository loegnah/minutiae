# Atlas Key 타입 추가

- **Goal**: Atlas에 서비스별 아이디·비밀번호, OAuth 연결, API key, `.env`를 한 노트에서 관리하는 `Key` 타입을 추가한다. 사용자는 빈 상태에서 버튼으로 필요한 항목을 복수 추가하고, 기존 `Key`의 아이디·비밀번호를 재사용하며, 포커스 시 자동 해제되는 마스킹·원클릭 복사·Obsidian 서식 메모를 중복 노출 없이 쓴다.
- **Success criteria**:
  - `key` 타입이 `@minutiae/shared`, `apps/search`, `apps/atlas`에 등록되고 `AtlasApi`(MCP·CLI)에서는 타입·런타임 모두 제외된다.
  - 새 `Key` 노트 생성과 타입 변환 시 `Secret`(`minutiae/object/key/secrets/`)이 기본으로 켜진다.
  - `key-account`, `key-api`, `env` 코드블럭과 자유 메모가 손실 없이 왕복 파싱·직렬화된다(내부 백틱 포함).
  - `Key` 상세 페이지에서 본문 원문이 숨겨지고, 4종 동적 추가·복수 등록·기존 계정 자동완성·`Key` 대상 OAuth wikilink 연결·포커스 자동 마스킹 해제·원클릭 복사·`MarkdownRenderer` 기반 보기/편집 메모가 동작한다.
  - `bun run lint && bun run typecheck && bun test && bun run build`가 모두 통과한다.
- **Out of scope**:
  - 비밀번호 암호화 저장 또는 외부 비밀번호 관리자 연동.
  - `AtlasApi`·MCP·CLI를 통한 `key` 조회·수정(의도적 제외).
  - CodeMirror 6 인라인 코드블럭 숨김 확장.
- **Phase order & dependencies**: Phase 1 (`keyDocument` 순수 도메인 모델·파서) -> Phase 2 (`key` 타입 레지스트리·보안 경계·검색·홈·인덱스) -> Phase 3 (`Key` 상세 레이아웃·`PageActions` 확장·스타일·최종 검증).

## Phase 1: `keyDocument` 순수 도메인 모델·파서·직렬화 구현

- **Depends on**: None
- **Files**:
  - [x] Create `apps/atlas/src/page/keyDocument.ts`
  - [x] Create `apps/atlas/test/keyDocument.test.ts`
- **Changes**:
  - [x] `KeyAccount`, `KeyApiKey`, `KeyEnv`, `KeyDocument`, `KeyAccountSuggestion` 타입 정의
  - [x] `parseKeyBody` / `serializeKeyBody` 구현 (`key-account`, `key-api`, `env` 펜스 추출·재조립, 가변 백틱 길이 이스케이프, 일반 코드블럭과 자유 메모 보존)
  - [x] `maskApiKey`, `parseEnvMaskLines`, `collectAccountSuggestions` 순수 함수 구현
  - [x] 엣지 케이스(내부 백틱, 콜론 포함 비밀번호, 빈 블록, 일반 코드블럭 보존, 계정 중복 제거) 단위 테스트 작성
- **Verification gate** (must pass before advancing):
  - [x] Static & unit check: `bun test apps/atlas/test/keyDocument.test.ts && bun run typecheck && bun run lint`
  - [x] Real-surface check: `bun test apps/atlas/test/keyDocument.test.ts`로 실제 마크다운 샘플 왕복 파싱·직렬화 결과 검증
- **You see**: `keyDocument.test.ts` 전 항목 통과 및 typecheck·lint 오류 0건.
- **Notes**: None.

## Phase 2: `key` 타입 등록·보안 경계·검색·홈·인덱스 연결

- **Depends on**: Phase 1
- **Files**:
  - [x] Edit `packages/shared/src/objectTypes.ts`
  - [x] Edit `packages/shared/src/atlasApi.ts`
  - [x] Edit `packages/shared/src/typeLooks.ts`
  - [x] Edit `packages/shared/test/objectTypes.test.ts`
  - [x] Edit `apps/search/src/typeFilter.ts`
  - [x] Edit `apps/atlas/src/schema.ts`
  - [x] Edit `apps/atlas/src/objectCreator.ts`
  - [x] Edit `apps/atlas/src/home/nav.ts`
  - [x] Edit `apps/atlas/src/home/types.ts`
  - [x] Edit `apps/atlas/src/home/homePage.ts`
  - [x] Create `apps/atlas/src/home/indexes/key.ts`
  - [x] Edit `apps/atlas/src/home/indexes/index.ts`
  - [x] Edit `apps/atlas/src/page/layouts/index.ts`
  - [x] Edit 관련 테스트 (`apps/atlas/test/schema.test.ts`, `apps/atlas/test/indexes.test.ts`, `apps/atlas/test/home.test.ts`, `apps/atlas/test/nav.test.ts`, `apps/atlas/test/atlasScreens.test.ts`, `apps/search/test/search.test.ts`)
- **Changes**:
  - [x] `MINUTIAE_OBJECT_TYPES`에 `api: boolean` 추가 및 `key: { atlas: true, tracker: false, api: false }` 등록
  - [x] `ATLAS_ENTITY_TYPES`가 `api: true`인 타입만 포함하도록 파생해 `key`를 MCP·CLI에서 원천 차단
  - [x] `TYPE_LOOKS.key` (`⚿`, `key-round`, `Key`, `rose`)와 `KOREAN_NAMES.key` (`키`) 추가
  - [x] `TypeSchema.defaultSecret` 추가 및 `key` 스키마(`KEY`, `defaultSecret: true`, `mnt_oauth`) 정의, `createFromPlan`·`setObjectType`에 반영
  - [x] `Directory` 그룹과 홈 빠른 생성에 `key` 추가, `keyIndex` 필터(`Secret`/`Public`, `OAuth`, `아이디/비번`, `API Key`, `.env`) 및 카드 요약 구현
- **Verification gate** (must pass before advancing):
  - [x] Static & unit check: `bun run lint && bun run typecheck && bun test`
  - [x] Real-surface check: `apps/server/test/mcpClient.test.ts`와 `apps/atlas/test/api.test.ts`에서 MCP tool schema에 `key`가 제외됨을 확인하고 `apps/atlas/test/indexes.test.ts`에서 `keyIndex` 렌더링 검증
- **You see**: 전체 테스트 스위트와 typecheck·lint 통과, `ATLAS_ENTITY_TYPES`에 `key` 미포함 확인.
- **Notes**: `apps/atlas/test/api.test.ts`와 `apps/server/test/mcpClient.test.ts`는 `key`가 `ATLAS_ENTITY_TYPES`에서 자동 제외되어 기존 기대값 그대로 통과했다. `apps/atlas/test/atlasScreens.test.ts`의 홈 타일 수(9 -> 10)를 갱신했다.

## Phase 3: `Key` 상세 페이지 레이아웃·`PageActions` 확장·스타일·최종 검증

- **Depends on**: Phase 2
- **Files**:
  - [x] Edit `apps/atlas/src/page/context.ts`
  - [x] Edit `apps/atlas/src/page/pageActions.ts`
  - [x] Create `apps/atlas/src/page/layouts/key.ts`
  - [x] Edit `apps/atlas/src/page/layouts/index.ts`
  - [x] Edit `apps/atlas/styles.css`
  - [x] Edit `apps/atlas/test/pageFixtures.ts`
  - [x] Edit `apps/atlas/test/fakeDom.ts`
  - [x] Create `apps/atlas/test/layouts.key.test.ts`
- **Changes**:
  - [x] `PageActions`에 `writeBody`, `listKeyAccounts`, `renderMarkdown`, `copyText` 추가 및 `pageActions.ts` 연결 (`writeBody`는 `replaceNoteBody`로 frontmatter를 보존하고 직렬 큐로 경합 방지)
  - [x] `keyLayout` 구현: `collapseBody: true`, `readsNote: true`, 헤더에서 `mnt_created`·`mnt_oauth` 숨김
  - [x] `+ 아이디 / 비번`, `+ OAuth`, `+ API Key`, `+ .env` 버튼으로 빈 상태에서 복수 동적 추가
  - [x] 아이디 입력 포커스·타이핑 시 다른 `Key` 계정 제안 드롭다운(선택 시 아이디·비밀번호 자동 채움), 비밀번호·API key 기본 마스킹 + 포커스 시 자동 해제 + 수동 보기 토글 + 복사 버튼
  - [x] `.env` 코드블럭 카드 + 값 가리기 토글 + 포커스 시 자동 해제 + 통째로 복사 버튼
  - [x] `메모` 패널: `MarkdownRenderer` 기반 서식 보기 + 클릭 시 `textarea` 편집 전환 + blur/Escape 저장
  - [x] 하단 `연결` 패널 및 `apps/atlas/styles.css` 라이트/다크/모바일 스타일 추가
- **Verification gate** (must pass before advancing):
  - [x] Static & unit check: `bun run lint && bun run format && bun run typecheck && bun test`
  - [x] Real-surface check: `layouts.key.test.ts`에서 빈 상태·복수 추가·계정 자동완성·포커스 마스킹 해제·복사·OAuth 링크·메모 보기/편집 전환·삭제 검증 및 `bun run build`로 `dist/minutiae-atlas/`·`dist/minutiae-search/`·`dist/minutiae-server/` 프로덕션 번들 생성 확인
- **You see**: 전체 테스트·린트·타입체크·프로덕션 빌드 성공 및 `Key` 상세 페이지 인터랙션 시나리오 전부 통과.
- **Notes**: `main.ts`는 `pages.unmountAll()`이 이미 `page.cleanup.run()`을 호출하므로 `renderMarkdown`의 `Component.unload()`가 별도 `main.ts` 수정 없이 정리된다. 클립보드 복사 테스트를 위해 `PageActions.copyText`를 추가했다. 교차 모델(`claude/opus`) 리뷰 뒤 commit `f3e3cd1`에서 아이디 자동완성 Enter·IME 처리, 멀티라인 API key `textarea` 전환, `applyGuardedBodyUpdate` 충돌 감지, `.env`·계정 마스킹 상태 유지, 메모 컨테이너 분리·Escape 저장, Minutiae Search `key` 본문 제외, `api.ts` 비공개 `Key` 링크 차단, CommonMark 펜스 보강, 팝아웃 창 `ownerDocument` 처리를 반영했다. 라이브 Obsidian 실행 검증은 미수행(가상 DOM 테스트와 프로덕션 빌드로 검증).

## Appendix A. Prototype evidence

- [mockup.html](./mockup.html): 빈 상태, 채워진 예시, 저장 방식(안 1 본문 코드블럭 + 원문 숨김 + 전용 메모 vs 안 2 Frontmatter)과 실시간 `.md` 직렬화 결과를 비교해 안 A(본문 코드블럭 + 원문 숨김 + `MarkdownRenderer` 전환 메모)로 확정했다.

## Appendix B. Alternatives rejected

See [INTENT.md](./INTENT.md).

## Appendix C. Risks

- **Phase 1**: 비밀번호나 `.env` 안에 ` ``` `가 들어 있을 때 코드 펜스가 조기 종료될 수 있다. 직렬화 시 내용의 최장 백틱 연속 길이 + 1로 펜스를 열고 닫아 방지한다.
- **Phase 2**: `MINUTIAE_OBJECT_TYPES` 변경으로 `apps/search`, `apps/server`, `packages/shared`, `apps/atlas`의 기존 스냅샷·목록 테스트가 영향받는다. 전체 테스트 스위트로 누락을 확인한다.
- **Phase 3**: 카드 입력 중 파일 저장이 `NoteLines` 갱신을 일으켜 리렌더가 포커스를 끊을 수 있다. `PageMounter.isEditingInside`가 포커스 중 리렌더를 지연시키므로 로컬 상태(`doc`)를 기준으로 직렬 쓰기하고, 카드 추가·삭제 시에만 즉시 갱신한다.
