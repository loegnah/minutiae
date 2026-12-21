# Atlas 객체 기반 노트 플러그인 추가

- **Problem**: 업무와 개발 기록을 Capacities나 Anytype처럼 타입이 있는 객체로 쓰고 서로 연결하려 한다. 지금 볼트에서 타입이 있는 노트는 트래커의 area, initiative, project, issue뿐이고 사람, 미팅, 설계 결정, 시스템 구성 요소는 일반 노트로 흩어져 있다. 일반 노트를 쓰는 방식은 그대로 유지해야 한다.
- **Direction**: See [PLAN.md](./PLAN.md).

## 확인한 사실

- 키 접두사는 `mnt_` 하나이고 플러그인 구분이 없다. 여러 플러그인이 같이 쓰는 키는 `mnt_object`, `mnt_created`, `mnt_description`, `mnt_color`, `mnt_related`다(`packages/shared/src/frontmatterKeys.ts`).
- 타입마다 폴더가 하나다(`objectTypeFolder`). 폴더의 `object.json`은 그 타입을 쓰는 플러그인을 `usedBy`에 적고 `addObjectManifestUser`가 기존 항목을 지키면서 플러그인을 추가한다(`packages/shared/src/objectFolders.ts`).
- 트래커는 노트가 타입 폴더 아래(하위 폴더 포함)에 있고 `mnt_object`가 그 타입일 때만 읽는다. `secrets/` 하위 폴더도 똑같이 읽는다(`isInObjectTypeFolder`).
- 볼트 `/Users/hg/note/brain`은 2026-12-21 마이그레이션 뒤 `minutiae/object/{area,initiative,project,issue}/`에 트래커 노트가 있고 네 `object.json` 모두 `{"usedBy": ["tracker"]}`다.
- 트래커 관계 키(`mnt_area`, `mnt_initiative`, `mnt_project`)는 `AREA-2` 같은 id를 저장한다. Obsidian 링크 그래프는 이 값을 링크로 보지 않는다. `mnt_related`는 wikilink 목록이고 트래커 모달에서 편집한다.
- 설치된 `obsidian` 1.13.1 타입 정의에 `Plugin.registerBasesView`가 있다(`node_modules/obsidian/obsidian.d.ts:5009`).
- Obsidian 속성 타입은 속성 이름마다 볼트 전체에 하나다(볼트의 `.obsidian/types.json`). 새 속성 타입이나 입력 UI를 등록하는 공개 API는 없다(이전 조사 결과이고 이번에 다시 확인하지 않았다).
- 트래커 모달은 노트 본문을 `textarea`로 편집한다(`apps/tracker/src/markdownTextarea.ts`).
- 이 저장소에서 쓰는 Claude Code 설정에는 `Read(./**/secrets/**)` 거부 규칙이 있다.

## Options weighed

- **이름 `Atlas`(`minutiae-atlas`)** — Chosen: 짧고 업무 지도라는 뜻이 맞다. Lattice, Nexus도 후보였고 Codex는 Codex 에이전트와 헷갈려서 뺐다.
- **트래커와 코드를 분리하고 데이터로만 연결** — Chosen: 트래커는 Linear식 상태 흐름, 보드 순서, id 체계를 코드에 담고 있고 Atlas는 스키마로 움직이는 모델이 필요하다. 두 플러그인은 같은 폴더와 키 규칙, wikilink로 만난다.
- **트래커를 Atlas 위의 타입 묶음으로 재구성** — Rejected: 트래커를 크게 고쳐야 하고 플러그인마다 따로 확장하기 어려워진다.
- **`mnt_` 단일 접두사, 뷰어는 접두사를 떼고 표시** — Chosen: 다른 플러그인이나 사용자 속성과 겹치지 않고 키가 짧다. 구분자가 밑줄이라 Bases와 Dataview에서 이름 그대로 쓴다. Obsidian 기본 키(`tags`, `aliases`, `cssclasses`)만 접두사 없이 쓴다.
- **플러그인별 접두사(`mnt_tracker_*`, `mnt_common_*`, `mnt_atlas_*`)** — Rejected: 트래커에 한 번 적용했다가 `object.json`의 `usedBy`로 타입 사용처를 밝히는 방식으로 바꿨다.
- **점 구분자(`mnt.tracker.type`)** — Rejected: Bases 수식과 Dataview가 점을 중첩 접근으로 읽어서 매번 `note["mnt.tracker.type"]`처럼 써야 한다.
- **중첩 YAML(`mnt: { tracker: { type: issue } }`)** — Rejected: Obsidian 속성 패널이 중첩 값을 편집하지 못한다.
- **`minutiae/object/<type>/` 폴더와 `object.json`의 `usedBy`** — Chosen: minutiae 데이터를 한 폴더에 모으고 어느 플러그인이 어떤 타입을 쓰는지 파일로 드러낸다. Atlas는 자기가 쓰는 타입 폴더의 `usedBy`에 `atlas`를 더한다.
- **폴더와 `mnt_object`가 둘 다 맞아야 객체로 인식** — Chosen: 다른 타입 폴더에 잘못 둔 노트를 그 타입으로 읽지 않는다.
- **위치는 자유, frontmatter만으로 타입 판별** — Rejected: 폴더 규칙으로 바꿨다.
- **트래커와 같이 쓰는 타입 initiative, project, issue** — Chosen: initiative는 기한 없는 업무 대상(예: `minutiae`)이고 Atlas에서 다른 객체가 모이는 중심이다. 같은 노트를 트래커는 보드로, Atlas는 객체 페이지로 본다. area는 트래커만 쓴다.
- **Atlas 전용 타입 decision, meeting, note, person, organization, component** — Chosen: decision은 ADR이다(상태 proposed·accepted·superseded, 날짜, initiative와 component 링크, 대체한 decision 링크). component는 서비스와 저장소를 한 타입으로 묶는다(저장소 URL, 기술 스택, 담당자, 의존하는 component). note는 일반 문서다.
- **repository를 component와 별도 타입으로 분리** — Rejected: 저장소 하나에 구성 요소가 여러 개일 수 있지만(이 저장소의 `apps/*`) 지금은 component의 저장소 URL로 충분하다. 저장소에 기록할 내용이 늘면 다시 나눈다.
- **book 타입** — Rejected: 업무와 개발 기록에 쓰지 않는다.
- **Atlas 전용 기한 있는 project** — Rejected: 기한 있는 일은 트래커와 같이 쓰는 project가 맡는다.
- **파일 하나가 객체 하나, 파일 이름은 트래커와 같은 `<ID> <제목>.md`** — Chosen: 제목이 같은 객체를 ID로 구분한다. 화면에는 ID를 뗀 제목을 보이고 본문 링크는 `[[PER-3 김철수|김철수]]`처럼 별칭을 단다. ID 규칙은 [`261221-tracker-ids`](../261221-tracker-ids/)가 정한다.
- **Atlas가 만드는 노트는 제목이 곧 파일 이름(ID 없음)** — Rejected: 처음에 골랐다가 바꿨다. 제목이 같은 객체(볼트의 project `유지보수` 두 개)를 구분할 수 없다.
- **관계는 frontmatter wikilink로 저장하고 역방향은 `metadataCache`로 계산** — Chosen: 파일 이름을 바꾸면 Obsidian이 링크를 고치고 그래프와 백링크에 나온다.
- **블록 단위 객체, 별도 DB** — Rejected: 객체가 마크다운 파일 하나라는 구조를 잃는다.
- **객체 페이지는 MarkdownView 확장(위 헤더, 아래 연결된 객체 영역)** — Chosen: 본문은 Obsidian 에디터로 쓴다. 헤더는 접두사를 뗀 속성을 타입 스키마대로 편집한다. 속성 타입이 볼트 전체에 하나라서 Obsidian 속성 패널로는 타입별 선택지를 줄 수 없다. 연결된 객체 영역은 이 객체를 가리키는 객체를 타입별로 묶는다.
- **커스텀 ItemView로 페이지 전체를 그리기** — Rejected: 트래커 모달처럼 본문을 `textarea`로 편집하게 된다(에디터를 넣는 공개 방법은 프로토타입으로 확인하지 않았다).
- **타입별 모아 보기는 Bases(`registerBasesView`)** — Chosen: 테이블, 카드, 필터를 다시 만들지 않는다.
- **타입 정의는 스키마 데이터, MVP는 코드에 내장** — Chosen: 커스텀 타입은 사용자가 같은 스키마를 정의하는 일이 된다.
- **MVP 필드 종류 text, number, date, checkbox, choice, link(대상 타입, 단일 또는 다중)** — Chosen: Obsidian 속성 타입과 1:1로 맞아서 플러그인을 꺼도 값을 읽는다.
- **타입 폴더 아래 `secrets/` 하위 폴더** — Chosen: 플러그인은 일반 노트와 똑같이 읽는다. LLM 도구가 읽지 못하게 막는 일은 각 도구 설정이 맡는다.
- **비밀 값 전용 확장자, 내용 암호화, `app.secretStorage`** — Rejected: 폴더 구분만으로 충분하다고 사용자가 정했다.
- **`mnt_related`로 트래커 노트와 Atlas 객체 연결** — Chosen: 트래커 노트에서 Atlas 객체를 가리키면 Atlas의 연결된 객체 영역에 나온다. 트래커 쪽은 구현되어 있다.
- **타입별 필드는 에이전트가 정한다** — Chosen: 사용자가 세부 필드에는 관여하지 않기로 했다. 필드표는 PLAN.md Phase 1에 둔다.
- **관계 값을 wikilink로 통일(트래커 포함)** — Chosen: Obsidian은 frontmatter 링크를 링크로 추적한다(`CachedMetadata.frontmatterLinks`, 1.4.0, `node_modules/obsidian/obsidian.d.ts:1458`). 백링크, 그래프, 링크 갱신이 모든 관계에 똑같이 적용되고 Atlas에 트래커 전용 처리가 필요 없다. 트래커 쪽 변경은 [`261221-tracker-ids`](../261221-tracker-ids/)가 맡는다.
- **트래커 id 값을 Atlas가 직접 해석** — Rejected: Atlas의 연결된 객체 영역이 트래커 키를 따로 처리해야 하고 백링크와 그래프에는 여전히 보이지 않는다.
- **`@`는 기존 객체 링크, 새 객체 생성은 `/`** — Chosen: 사용자가 정했다. 볼트에서 Obsidian 코어 Slash commands가 켜져 있다(`.obsidian/core-plugins.json`의 `slash-command: true`).
- **새 객체에 Obsidian 코어 Templates 적용** — Rejected: Templates는 켜져 있지만(폴더 `obsidian/template`) 플러그인이 템플릿을 적용하는 공개 API가 없다(`obsidian.d.ts`에 template 관련 선언이 없다). 내부 API를 쓰면 Obsidian 업데이트에 깨진다. 사용자가 문제가 있으면 하지 않기로 했다.
- **타입 지정 명령이 `mnt_object`를 넣고 노트를 타입 폴더로 옮긴다** — Chosen: 객체로 인식되려면 폴더가 맞아야 한다. `app.fileManager.renameFile`로 옮겨 링크를 유지한다.

## Open questions

- 객체 페이지 헤더를 붙이는 방식(에디터 DOM 위에 삽입, CodeMirror 확장)과 읽기 모드 지원 — PLAN.md Phase 2 첫 단계에서 프로토타입으로 정한다.
- 커스텀 타입 스키마를 둘 곳(`object.json`에 필드 정의를 넣을지) — 커스텀 타입 단계에서 정한다.
- 색상표 공유 — Atlas가 `mnt_color`를 쓰기 시작할 때 `apps/tracker/src/entityColors.ts`를 `packages/shared`로 옮긴다.
