# 트래커 ID와 제목을 파일 이름 하나로 모으기

- **Goal**: 트래커 노트의 ID와 제목은 파일 이름 `<ID> <제목>.md`에만 있다. 타입마다 ID 접두사는 타입 폴더 `object.json`의 `idPrefix`에 있고 파일 이름과 번호를 다루는 함수는 `packages/shared`에 있어서 Atlas도 같은 규칙을 쓴다. 트래커는 관계 키를 wikilink로 저장해서 Obsidian 백링크, 그래프, 링크 갱신이 관계를 본다. 사용자가 보던 보드 제목과 ID는 그대로다.
- **Success criteria**:
  - 볼트의 트래커 노트에 `mnt_id`와 `mnt_title`이 없고 파일 이름이 Appendix A대로다. 보드 제목은 마이그레이션 전과 같다(`/`가 든 제목 3개만 `/`가 공백이 된다).
  - 관계 키(`mnt_area`, `mnt_initiative`, `mnt_project`)가 wikilink다. `obsidian backlinks`로 project를 가리키는 issue를 찾는다.
  - 네 `object.json`에 `idPrefix`(AREA, INI, PRJ, ISS)가 있고 트래커 설정에 이슈 접두사 항목이 없다. 새 issue가 `ISS-23`으로 만들어진다.
  - 모달에서 제목을 바꾸면 ID는 그대로 두고 파일 이름이 바뀐다.
  - 트래커 보드, 모달, 탭, 드래그 앤 드롭과 MCP 도구(id로 조회)가 그대로 동작한다.
  - `bun run lint`, `bun run typecheck`, `bun test`가 통과하고 마이그레이션 명령과 코드가 남지 않는다.
- **Out of scope**: Atlas 플러그인(`261221-atlas`), TrackerApi와 MCP 인자 변경, 탭 기록 형식 변경, 탭 제목과 파일 탐색기에서 ID 숨기기.
- **Phase order & dependencies**: Phase 1 (공용 ID 규칙, 트래커 코드, 볼트 마이그레이션) -> Phase 2 (마이그레이션 명령 삭제).

## Phase 1: 공용 ID 규칙과 트래커 코드, 볼트 마이그레이션

- **Depends on**: None
- **Files**:
  - [x] Create `packages/shared/src/objectIds.ts`
  - [x] Create `packages/shared/test/objectIds.test.ts`
  - [x] Edit `packages/shared/src/objectFolders.ts`
  - [x] Edit `packages/shared/package.json`
  - [x] Edit `apps/tracker/src/model.ts`
  - [x] Edit `apps/tracker/src/store.ts`
  - [x] Edit `apps/tracker/src/modal.ts`
  - [x] Edit `apps/tracker/src/settings.ts`
  - [x] Edit `apps/tracker/src/main.ts`
  - [x] Edit `apps/tracker/src/tabs.ts`
  - [ ] Edit `apps/tracker/src/api.ts`
  - [x] Create `apps/tracker/src/idMigration.ts` (Phase 2에서 지운다)
  - [x] Edit 위 파일의 테스트(`apps/tracker/test/*`, `packages/shared/test/*`)
- **Changes**:
  - [x] `objectIds.ts`: 트래커의 `LEADING_ID_PATTERN`, `inferIdAndTitle`(파일 이름 부분), `nextEntityId`, `sanitizeFileName`, `buildEntityFileName`, `normalizePrefix`를 옮긴다. `parseObjectFileName(basename)`은 `{ id: string | null, title }`을 돌려준다. `nextObjectId(prefix, basenames)`는 타입 폴더 안(하위 폴더 포함) 모든 `.md` 파일 이름에서 같은 접두사의 가장 큰 번호 + 1을 돌려준다. 공용 타입 기본 접두사(initiative INI, project PRJ, issue ISS)도 여기 둔다. 트래커 호출부를 옮긴 뒤 트래커의 원래 함수를 지운다(`tabs.ts`의 `TAB` id도 새 함수를 쓴다).
  - [x] `objectFolders.ts`: `ObjectManifest`에 `idPrefix?: string`을 더하고 `object.json`에 `idPrefix`가 없으면 기본 접두사를 써 넣는 함수를 둔다. 트래커는 노트를 만들 때 `object.json`의 `idPrefix`를 읽는다. area 기본 접두사 AREA는 트래커에 둔다. `store.ts:539`, `store.ts:617`, `store.ts:760`의 고정 접두사와 `issuePrefix` 설정(`settings.ts:9`, `store.ts:145`, `main.ts:53`, `main.ts:268`)을 지운다.
  - [x] 트래커 제목은 파일 이름에서 ID를 뗀 값이다. `mnt_id`와 `mnt_title`을 읽지도 쓰지도 않는다. 파일 이름에 ID가 없으면 지금처럼 파일 이름 전체를 id로 쓴다. 모달이나 `TrackerApi`에서 제목을 바꾸면 `app.fileManager.renameFile`로 `<ID> <새 제목>.md`로 바꾼다. vault adapter에 이름 바꾸기를 더한다. 트래커 카드는 지금처럼 ID를 보여 준다.
  - [x] 관계를 쓰는 곳(`store.ts:663`, `store.ts:808`, `store.ts:1006`과 같은 함수의 갱신 경로)이 `"[[<linktext>]]"`를 쓴다. linktext는 vault adapter가 `app.metadataCache.fileToLinktext`로 만든다(`modal.ts:309`가 같은 방식이다). 읽기는 `normalizeEntityRef`와 `matchesEntityRef`가 그대로 맡는다.
  - [x] `TrackerApi`(version 2)와 MCP 도구는 id 인자를 그대로 쓴다. 탭 기록(`initiativeId`, `projectId`)도 그대로 둔다.
  - [x] 일회용 마이그레이션 명령 `migrate-id-file-names`(`idMigration.ts`)를 만든다. Obsidian 안에서 `app.fileManager.renameFile`로 실행해야 다른 노트의 링크가 함께 고쳐진다.
    - `mnt_title`이 파일 이름의 제목 부분과 다른 노트를 `<ID> <mnt_title>.md`로 바꾼다. 제목의 `/` 등은 `sanitizeFileName`대로 공백이 된다. 바꿀 이름이 이미 있거나 `mnt_id`가 파일 이름의 ID와 다르면 바꾸지 않고 충돌로 센다.
    - 이름을 다 바꾼 뒤 관계 값이 맨 id이면 그 id의 노트로 가는 wikilink로 바꾼다. 대상을 찾지 못한 값은 그대로 두고 충돌로 센다.
    - `mnt_id`와 `mnt_title`을 지운다.
    - 네 `object.json`에 `idPrefix`를 쓴다. issue는 지금 트래커 설정의 `issuePrefix` 값이다.
    - 바꾼 수와 충돌을 Notice와 콘솔에 남긴다. 두 번 실행해도 결과가 같다.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint && bun run typecheck && bun test`
  - [x] Real-surface check: 볼트 `minutiae/object/`와 `.obsidian/plugins/minutiae-tracker/data.json`을 백업한다. `bun run build && bun run deploy`로 배포하고 트래커를 다시 읽힌 뒤 바로 `obsidian command id=minutiae-tracker:migrate-id-file-names`를 실행한다. 모든 트래커 노트에 `mnt_id`와 `mnt_title`이 없고 파일 이름이 Appendix A와 같다. 관계 값이 모두 wikilink이고 `obsidian backlinks path="minutiae/object/project/PRJ-12 Tracker UX UI 개선.md"`가 그 project의 issue를 돌려준다. 네 `object.json`에 `idPrefix`가 있다. 명령을 한 번 더 실행해도 바뀌는 파일이 없다.
- **You see**: `PRJ-13 Objects 플러그인 개발.md`가 `PRJ-13 Atlas 플러그인 개발.md`가 되고 issue frontmatter가 `mnt_project: "[[PRJ-12 Tracker UX UI 개선]]"` 형태가 된다.
- **Notes**: None.

## Phase 2: 마이그레이션 명령 삭제

- **Depends on**: Phase 1
- **Files**:
  - [x] Delete `apps/tracker/src/idMigration.ts`와 그 테스트
  - [x] Edit `apps/tracker/src/main.ts`
- **Changes**:
  - [x] `migrate-id-file-names` 명령과 마이그레이션에만 쓰던 코드를 지운다.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint && bun run typecheck && bun test`
  - [x] Real-surface check: 다시 배포한 뒤 `obsidian commands filter=minutiae-tracker`에 마이그레이션 명령이 없다. 트래커 보드가 열리고 제목과 계층이 Phase 1 뒤와 같다.
- **You see**: 명령 팔레트에 트래커 마이그레이션 명령이 없다.
- **Notes**: None.

## Appendix A. Prototype evidence

- 볼트 노트 18개는 `mnt_title`이 파일 이름의 제목 부분과 다르다. ISS-16(`앞/뒤로가기 추가`)은 `/`만 달라서 이름을 바꾸지 않는다. 나머지 17개의 새 이름은 아래와 같다. project 두 개의 제목이 `유지보수`로 같지만 ID로 구분된다.

  | 지금 파일 이름                                          | 새 파일 이름                                      |
  | :------------------------------------------------------ | :------------------------------------------------ |
  | INI-2 LG                                                | INI-2 Trader                                      |
  | INI-3 Loegnah                                           | INI-3 OTR                                         |
  | INI-4 고객용 릴리즈노트                                 | INI-4 RN(고객용 릴리즈노트)                       |
  | ISS-1 캘린더 일정 추가할떄 올해까지밖에 날짜 선택이안됨 | ISS-1 캘린더 일정 추가할떄 올해까지만 날짜 선택됨 |
  | ISS-2 outband 형제 중복 범위 기준 더 낮추기             | ISS-2 outband 형제 중복 범위 기준 낮추기          |
  | PRJ-2 Trader 유지보수                                   | PRJ-2 유지보수                                    |
  | PRJ-3 OTR 위키 시스템 개편                              | PRJ-3 위키 시스템 개편                            |
  | PRJ-4 RN 테스트 페이지 개발                             | PRJ-4 테스트 페이지 개발                          |
  | PRJ-5 Trader Effect 적용                                | PRJ-5 Effect 적용                                 |
  | PRJ-6 OTR 시리즈 개편                                   | PRJ-6 시리즈 개편                                 |
  | PRJ-7 OTR 개인 설정 기능 개발                           | PRJ-7 개인 설정 기능 개발                         |
  | PRJ-8 OTR 작가 브랜딩 개발                              | PRJ-8 작가 브랜딩 개발                            |
  | PRJ-9 OTR 커뮤니티 및 모집게시판 확장                   | PRJ-9 커뮤니티 및 모집게시판 확장                 |
  | PRJ-10 devmate 유지보수                                 | PRJ-10 유지보수                                   |
  | PRJ-11 devamte UX UI 업그레이드                         | PRJ-11 UX UI 업그레이드                           |
  | PRJ-12 minutiae UX UI 개선                              | PRJ-12 Tracker UX UI 개선                         |
  | PRJ-13 Objects 플러그인 개발                            | PRJ-13 Atlas 플러그인 개발                        |

- 아직 확인하지 않은 것: `renameFile`이 frontmatter 링크도 고치는지(Phase 1 검증).

## Appendix B. Alternatives rejected

See [INTENT.md](./INTENT.md).

## Appendix C. Risks

- **볼트 파일 이름 변경**: 파일 17개 이름과 관계 값 수십 개를 바꾼다. 백업을 먼저 하고 찾지 못한 id와 이름 충돌은 바꾸지 않고 보고한다.
- **배포와 마이그레이션 사이**: 새 트래커는 `mnt_title`을 읽지 않아서 마이그레이션 전에는 17개가 파일 이름 제목으로 보인다. 배포 뒤 바로 실행한다.
- **`/`가 든 제목 3개**(`앞/뒤로가기 추가`, `UX/UI 업그레이드`, `Tracker UX/UI 개선`)는 `/`가 공백으로 보인다.
