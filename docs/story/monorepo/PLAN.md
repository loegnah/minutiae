# 플러그인 2개 + 공용 패키지 모노레포 전환

- **Goal**: 플러그인 `minutiae` 하나에 묶인 기능을 `minutiae-pack`(codeBlockSelect, noteType, 표 넓게 보기)과 `minutiae-explorer`(분할 탐색기, 현재 파일 따라가기)로 나눠 버전을 따로 매긴다. 공용 코드는 `@minutiae/shared` 패키지에 둔다.
- **Success criteria**:
  - `bun run build` 한 번으로 `dist/minutiae-pack/`과 `dist/minutiae-explorer/`에 각각 `main.js`, `manifest.json`, `styles.css`가 생긴다.
  - 두 `main.js` 모두 `@minutiae/shared`를 `require`하지 않는다(공용 코드가 번들 안에 들어감).
  - `bun run deploy`가 두 플러그인과 테마를 보관함의 `.obsidian/plugins/<id>/`, `.obsidian/themes/minutiae/`로 복사한다.
  - `bun run lint`, `bun run typecheck`, `bun test`가 통과한다.
- **Out of scope**: 공식 스토어 등록과 배포용 저장소/CI. 기능 동작 변경(지우는 예제 코드 제외). CSS 클래스 이름(`minutiae-*`) 변경. 기존 `data.json` 설정 이전.
- **Phase order & dependencies**: Phase 1 (예제 코드 제거) -> Phase 2 (`@minutiae/shared` 도입) -> Phase 3 (`apps/` 분리, build·deploy 다중화) -> Phase 4 (문서).

목표 구조:

```
packages/shared/       @minutiae/shared  (package.json · src/index.ts)
apps/pack/             id minutiae-pack      manifest.json · src/ · styles.css · test/
apps/explorer/         id minutiae-explorer  manifest.json · src/ · styles.css · test/
theme/                 그대로
script/                build·deploy가 apps/*를 돌며 처리
dist/<id>/  ->  <vault>/.obsidian/plugins/<id>/
```

## Phase 1: 예제 코드 제거

- **Depends on**: None
- **Files**:
  - [x] Edit `src/main.ts`
  - [x] Edit `src/settings.ts`
  - [x] Delete `styles.css` (루트, 추적되는 오래된 사본)
  - [x] Delete `src/lib/.gitkeep`
- **Changes**:
  - [x] `src/main.ts:38-53`의 상태바 문구, 리본 아이콘, `Minutiae enabled` 알림, `hello-minutiae` 명령을 지운다.
  - [x] `exampleToggle` 설정 필드, 기본값, 설정 탭 줄을 지운다.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint && bun run typecheck && bun test && bun run build`
  - [x] Real-surface check: `grep -c "Say Hello\|Minutiae enabled" dist/main.js`가 `0`
- **You see**: 빌드가 성공하고 번들에 예제 문자열이 없다.
- **Notes**: None.

## Phase 2: `@minutiae/shared` 도입

- **Depends on**: Phase 1
- **Files**:
  - [x] Edit `package.json` (`"private": true`, `"workspaces": ["packages/*"]`)
  - [x] Create `packages/shared/package.json` (`"name": "@minutiae/shared"`, `exports`는 `./src/index.ts`)
  - [x] Create `packages/shared/src/index.ts`
  - [x] Edit `src/main.ts`, `src/settings.ts`
- **Changes**:
  - [x] `loadSettings(plugin, defaults)`: 기본값과 `plugin.loadData()` 결과를 합쳐 돌려준다(`src/main.ts:75-77`을 옮김).
  - [x] `addToggleSetting(containerEl, { name, desc, value, onChange })`: `src/settings.ts`에서 반복되는 토글 한 줄을 대신한다. `onChange` 안에서 값 반영, 부수 효과, 저장을 호출자가 정한다.
  - [x] 현재 플러그인이 두 함수를 쓰도록 바꾼다.
  - [x] `bun install`로 workspace 링크를 만든다.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint && bun run typecheck && bun test && bun run build`
  - [x] Real-surface check: `grep -c '@minutiae/shared' dist/main.js`가 `0`
- **You see**: 빌드가 성공하고 번들에 공용 코드가 들어가 있다.
  - **Notes**: `bun install`이 루트에 hoist돼 있던 `@codemirror/state/view`, `@lezer/common/lr`를 치워 테스트·타입체크가 깨짐 → 직접 import하므로 devDependencies에 4개를 정식 선언. workspace 링크가 안 생겨 `@minutiae/shared: workspace:*`를 root devDependencies에 추가. `loadSettings` 제네릭은 `Record<string, unknown>`이 아니라 `T extends object` (interface에 index signature 없음).

## Phase 3: `apps/`로 분리하고 build·deploy를 다중화

- **Depends on**: Phase 2
- **Files**:
  - [x] Create `apps/pack/manifest.json` (id `minutiae-pack`, name `Minutiae Pack`, version `0.1.0`)
  - [x] Create `apps/explorer/manifest.json` (id `minutiae-explorer`, name `Minutiae Explorer`, version `0.1.0`)
  - [x] Move `src/feature/codeBlockSelect.ts`, `src/feature/noteType.ts` -> `apps/pack/src/`
  - [x] Move `src/feature/splitExplorer.ts` -> `apps/explorer/src/`
  - [x] Move `test/codeBlockSelect.test.ts`, `test/noteType.test.ts` -> `apps/pack/test/`, `test/splitExplorer.test.ts` -> `apps/explorer/test/`
  - [x] Create `apps/pack/src/main.ts`, `apps/pack/src/settings.ts`, `apps/explorer/src/main.ts`, `apps/explorer/src/settings.ts` (기존 `src/main.ts`, `src/settings.ts`를 나눔)
  - [x] Split `src/styles.css`: 1-62줄(타입 배지, 표 넓게 보기) -> `apps/pack/styles.css`, 64-278줄(분할 탐색기) -> `apps/explorer/styles.css`
  - [x] Delete `manifest.json`(루트), `src/`, `test/`
  - [x] Edit `script/build.ts`, `script/deploy.ts`, `tsconfig.json`
- **Changes**:
  - [x] `build.ts`: `apps/*/manifest.json`을 찾아 앱마다 `apps/<dir>/src/main.ts`를 `dist/<id>/main.js`로 빌드하고 `manifest.json`, `styles.css`를 복사한다. `--watch`는 `apps/`와 `packages/`를 본다.
  - [x] `deploy.ts`: `dist/*/`마다 `.obsidian/plugins/<id>/`로 복사한다. 경로에 `.obsidian`이 있으면 그 폴더에 바로 복사하던 분기(`script/deploy.ts:29-34`)는 지운다.
  - [x] `tsconfig.json` `include`를 `apps/**/*.ts`, `packages/**/*.ts`, `script/**/*.ts`로 바꾼다.
  - [x] 각 `main.ts`는 자기 기능과 설정만 등록한다.
- **Verification gate**:
  - [x] Static & unit check: `bun run lint && bun run typecheck && bun test && bun run build`
  - [x] Real-surface check: `ls dist/*/`가 `minutiae-pack/`, `minutiae-explorer/` 아래 `main.js manifest.json styles.css`를 보여준다. 두 `main.js`에서 `grep -c '@minutiae/shared'`가 `0`이다. `bun run deploy <repo 안 임시 폴더>`로 `.obsidian/plugins/minutiae-pack/`, `.obsidian/plugins/minutiae-explorer/`, `.obsidian/themes/minutiae/`가 생기는지 보고 임시 폴더를 지운다.
- **You see**: `dist/`에 플러그인 폴더 2개가 생긴다.
  - **Notes**: 테스트 import 경로(`../src/feature/` → `../src/`) 수정. `script/build.ts`에서 `node:fs`의 `readdir`을 `node:fs/promises`로 고침(콜백 시그니처라 `withFileTypes` 불가). deploy 확인 때 상대 경로(`.tmp-...`)를 쓰면 `~/note/` 아래에 생기므로(`resolveDeployPath`) 반드시 repo 안 절대 경로로 실행 — 첫 시도분을 `~/note/`에서 삭제했고 repo에만 흔적 없음.
  - **Notes (검수)**: `bun run build`가 `dist/`를 지우고 다시 만들게 고쳤다. 이전 단계 빌드가 남긴 `dist/main.js` 등이 남아 있었고, 앱 이름을 바꾸면 옛 `dist/<id>/`가 계속 배포되기 때문이다. `dist/` 비우기는 실행마다 한 번만 해서 watch 재빌드가 실패해도 마지막 결과물이 남는다. `manifest.json`에 `id`가 없으면 조용히 건너뛰지 않고 실패하게 했다. `deploy.ts`는 `.obsidian`이 든 경로를 받으면 `.obsidian/.obsidian/...`에 복사하지 않고 실패한다. 루트 `package.json`의 낡은 `"main": "dist/main.js"`를 지웠다.

## Phase 4: 문서 갱신

- **Depends on**: Phase 3
- **Files**:
  - [x] Edit `README.md` (구조, 플러그인 2개, 명령)
  - [x] Edit `docs/INDEX.md`
- **Changes**:
  - [x] README에 플러그인별 기능, 새 플러그인 추가 방법(`apps/<dir>/manifest.json` + `src/main.ts`), 공용 코드 위치를 적는다.
- **Verification gate**:
  - [x] Static & unit check: `bunx oxfmt --check README.md docs`
  - [x] Real-surface check: README의 명령을 그대로 실행해 결과가 일치하는지 본다(`bun run build`).
- **You see**: README만 읽고 새 플러그인을 추가할 수 있다.
- **Notes**: None.

## Appendix A. Prototype evidence

- Bun.build가 workspace 패키지(`@minutiae/shared`)를 번들에 넣는지는 Phase 2·3 확인 단계에서 증명했다. 두 `main.js` 모두 `grep -c '@minutiae/shared'`가 `0`이다.

## Appendix B. Alternatives rejected

[INTENT.md](./INTENT.md)의 Options weighed 참고.

## Appendix C. Risks

- **기존 플러그인 중복 실행 (Phase 3 이후 배포)**: 보관함의 `.obsidian/plugins/minutiae/`는 배포 스크립트가 지우지 않는다. 켜 둔 채로 새 플러그인 둘을 켜면 같은 기능이 두 번 등록된다. Obsidian에서 `minutiae`를 끄고 폴더를 지워야 한다.
- **설정 초기화 (Phase 3 이후 배포)**: 두 플러그인 모두 새 id라 기존 `data.json`을 읽지 않는다. 모든 토글이 기본값 `true`로 돌아간다.
- **프로젝트 deploy 스킬 낡음 (Phase 3)**: `.agents/skills/deploy/SKILL.md`가 `.obsidian/plugins/minutiae` 경로와 `.obsidian` 직접 경로 사용법을 설명한다. 사용자 소유 파일이라 승인 없이 고치지 않는다.
