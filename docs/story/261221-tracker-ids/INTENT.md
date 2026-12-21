# 트래커 ID와 제목을 파일 이름 하나로 모으기

- **Problem**: 트래커 노트는 ID와 제목을 파일 이름과 `mnt_id`, `mnt_title`에 두 번 적는다. 볼트에서 18개가 어긋나 있다. 관계 키(`mnt_area`, `mnt_initiative`, `mnt_project`)는 맨 id라서 Obsidian 백링크, 그래프, 링크 갱신이 관계를 보지 못한다. ID 접두사가 트래커 코드와 설정에 있어서 같은 타입을 만들 Atlas(`261221-atlas`)가 같은 번호 체계를 쓸 수 없다.
- **Direction**: See [PLAN.md](./PLAN.md).

## 확인한 사실

- 트래커는 `mnt_id`, `mnt_title`이 있으면 파일 이름보다 먼저 쓴다(`apps/tracker/src/model.ts:391` `inferIdAndTitle`).
- ID 접두사는 코드에 고정된 AREA, INI, PRJ(`apps/tracker/src/store.ts:539`, `:617`, `:760`)와 설정 `issuePrefix`(`apps/tracker/src/settings.ts:17`, 기본값 ISS)다.
- 관계 값은 `store.ts:663`, `:808`, `:1006`에서 id로 쓴다. 읽기의 `normalizeEntityRef`(`model.ts:327`)는 wikilink의 별칭과 heading을 떼고 `matchesEntityRef`(`query.ts`)는 id, basename, 제목, 경로로 맞춘다.
- `mnt_related`는 이미 `fileToLinktext`로 wikilink를 쓴다(`apps/tracker/src/modal.ts:309`).
- 볼트 `/Users/hg/note/brain`의 트래커 노트 모두 `mnt_id`가 파일 이름의 ID와 같고 `mnt_title`은 노트마다 하나다. 18개는 `mnt_title`이 파일 이름의 제목 부분과 다르다. 그중 ISS-16은 `/`만 달라서 이름을 바꿀 노트는 17개다(PLAN.md Appendix A).
- 볼트 `.obsidian/app.json`의 `alwaysUpdateLinks`가 `true`다. `app.fileManager.renameFile`이 링크를 묻지 않고 고친다.
- 네 `object.json`은 모두 `{"usedBy": ["tracker"]}`다.

## Options weighed

- **모든 객체가 ID를 가지고 파일 이름 `<ID> <제목>.md`가 ID와 제목의 유일한 원본** — Chosen: 제목이 같은 객체(project `유지보수` 두 개)를 ID로 구분한다. `ISS-12` 같은 짧은 호칭과 MCP의 id 인자를 지킨다. 화면에는 ID를 뗀 제목을 보이고 ID는 카드나 헤더에 따로 보인다.
- **ID 제거, 제목 = 파일 이름** — Rejected: 제목이 겹치면 사용자가 이름을 따로 지어야 하고 짧은 호칭을 잃는다.
- **ID 대신 숨은 고유 값(UUID)** — Rejected: 사람이 쓰지 않는 값이 frontmatter에 남고 이름 겹침은 그대로다.
- **제목을 `mnt_title`에 따로 저장** — Rejected: 파일 이름과 값이 어긋난다.
- **어긋난 노트는 `mnt_title`(보드 제목)으로 파일 이름을 바꾼다** — Chosen: 사용자가 보던 제목을 남긴다. `/`는 공백이 된다.
- **어긋난 노트를 지금 파일 이름에 맞추기** — Rejected: 보드 제목 17개가 바뀐다.
- **ID 접두사는 타입 폴더 `object.json`의 `idPrefix`** — Chosen: 트래커와 Atlas가 같은 타입을 만들 때 접두사가 하나다. 번호는 폴더 안 파일 이름의 가장 큰 번호 + 1이고 계산 함수는 `packages/shared`에 둔다.
- **ID 접두사를 플러그인 코드나 설정에 두기** — Rejected: 플러그인마다 접두사가 갈라질 수 있다.
- **관계 값은 wikilink** — Chosen: Obsidian이 frontmatter 링크를 추적해서 백링크, 그래프, 이름 변경이 관계에 적용된다.
- **TrackerApi, MCP, 탭 기록은 id를 그대로 쓴다** — Chosen: ID를 유지하므로 바꿀 이유가 없다.
- **마이그레이션은 Obsidian 안의 일회용 명령** — Chosen: `renameFile`이 다른 노트의 링크를 함께 고친다. 적용과 확인 뒤 명령과 코드를 지운다.

## Open questions

- None.
