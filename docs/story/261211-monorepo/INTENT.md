# 플러그인 여러 개를 담는 모노레포 전환

- **Problem**: 서로 무관한 기능 4개(`splitExplorer`, `codeBlockSelect`, `noteType`, 표 넓게 보기)가 플러그인 `minutiae` 하나에 들어 있어 버전을 따로 매길 수 없다. 플러그인 버전은 `manifest.json`의 `version` 하나뿐이다. 앞으로 플러그인을 더 만들 계획이고 버전도 플러그인마다 따로 관리하려 한다.
- **Direction**: See [PLAN.md](./PLAN.md).

## 현재 구조가 하나짜리로 고정된 곳

- `manifest.json:2`: 루트에 manifest가 하나뿐이고 `"id": "minutiae"`로 정해져 있다.
- `script/build.ts:7,20-21,28,30`: 진입점 `src/main.ts` 하나를 `dist/main.js`로 빌드하고 manifest와 css도 하나씩 복사한다.
- `script/deploy.ts:31`: 배포 위치가 `.obsidian/plugins/minutiae`로 정해져 있다.
- `script/deploy.ts:29-30`: 경로에 `.obsidian`이 들어 있으면 그 폴더에 바로 복사한다. 플러그인이 여럿이면 파일이 섞인다.

기능끼리는 서로 참조하지 않는다. `src/lib/`는 비어 있고 `main.ts:26-36`은 기능을 등록하기만 한다. 저장하는 데이터는 설정 토글 6개(`src/settings.ts:5-12`)뿐이고 `exampleToggle`을 뺀 5개의 기본값이 `true`다. 두 플러그인 모두 새 id라 기존 `data.json`을 이어받지 않지만 기본값으로 돌아가도 끈 토글만 다시 끄면 된다.

그래도 플러그인으로 나누는 순간 공용 코드가 생긴다. 모든 플러그인에 아래 두 가지가 필요하다.

- 기본값과 저장값을 합쳐 불러오고 저장하는 코드(`src/main.ts:75-81`)
- 설정 탭의 토글 한 줄. 지금 `src/settings.ts:35-99`에 같은 모양으로 6번 반복된다.

## Options weighed

- **Bun workspaces + `packages/shared`** — Chosen: 공용 코드의 경계가 패키지 하나로 분명하다. 플러그인은 `@minutiae/shared`가 내보낸 것만 쓴다. 나중에 의존성이 다른 패키지를 추가할 자리도 이미 있다.
- **루트 `shared/` 폴더 + tsconfig `paths` 별칭** — Rejected: 설정은 더 짧지만 경로 별칭일 뿐이라 플러그인이 공용 코드 내부 파일까지 마음대로 가져다 쓸 수 있다.
- **공용 코드 없이 플러그인 폴더만 나누기** — Rejected: 설정 load/save와 토글 설정 탭을 플러그인마다 복사하게 된다.
- **플러그인마다 `package.json`** — Rejected: 버전은 `manifest.json`이 정하고 의존성이 모두 같다. 플러그인 의존성이 달라지면 그때 추가한다.
- **플러그인 폴더 이름 `apps/`** — Chosen: 모노레포에서 배포 단위를 `apps/`, 공용 라이브러리를 `packages/`에 두는 관례를 따른다. `plugins/`는 Obsidian 플러그인 외의 뜻(빌드 도구 플러그인 등)으로 읽힌다.
- **남는 플러그인 id `minutiae-pack`** — Chosen: 탐색기 `minutiae-explorer`와 같은 접두사 규칙을 쓴다. `minutiae`를 그대로 두면 묶음 플러그인이 저장소 전체 이름처럼 보인다.
- **탐색기만 분리해 플러그인 2개** — Chosen: 탐색기 기능은 `splitExplorer.ts` 610줄로 가장 크고 따로 손볼 일이 많다. 나머지 셋은 작은 편의 기능이라 한 플러그인에 묶는다.
- **기능마다 플러그인 4개** — Rejected: 작은 기능마다 manifest와 버전을 관리할 만큼 독립된 수명이 없다.
- **플러그인 하나에 기능 토글 유지** — Rejected: 탐색기 버전을 따로 매길 수 없다.
- **플러그인마다 저장소 분리** — Rejected: 공식 디렉터리는 저장소 루트의 `manifest.json`(기본 브랜치 HEAD)을 읽고, 설치할 때 `version`과 같은 태그의 GitHub Release에서 `main.js`, `manifest.json`, `styles.css`를 받는다([Submit your plugin](https://docs.obsidian.md/Plugins/Releasing/Submit+your+plugin)). 이 조건은 빌드 결과물만 플러그인별 배포용 저장소로 올려도 맞출 수 있어서 개발 저장소를 나눌 필요가 없다.

## Open questions

- 공식 스토어에 올릴 계획이 있는지. 있으면 모노레포에서 개발하고 플러그인마다 배포용 저장소를 둔다. 배포용 저장소 루트에는 `manifest.json`, `README.md`, `LICENSE`를 두고 Release에 빌드 결과물(`main.js`, `manifest.json`, `styles.css`)을 올린다. 설치는 이것만으로 된다. 다만 제출 심사에서 GitHub의 소스 코드를 보므로 모노레포를 공개하고 README에서 소스 위치를 연결해야 한다. 소스가 다른 저장소에 있어도 심사를 통과하는지는 확인하지 못했다.
