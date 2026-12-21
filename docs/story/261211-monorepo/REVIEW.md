# 플러그인 2개 + 공용 패키지 모노레포 전환

- **Finished**: 2026-12-11
- **Status**: Done
- **Result**: `apps/pack`(`minutiae-pack`), `apps/explorer`(`minutiae-explorer`), `packages/shared`(`@minutiae/shared`)로 나눴다. `bun run lint`, `bun run typecheck`, `bun test`(25 pass), `bun run build`가 통과하고, 저장소 안 임시 보관함 배포에서 두 플러그인과 테마 폴더가 생겼다. Obsidian 안에서 동작은 아직 확인하지 않았다.

## What went differently than expected

- `bun install`이 workspace를 만들면서 루트에 hoist돼 있던 `@codemirror/state`, `@codemirror/view`, `@lezer/common`, `@lezer/lr`를 치웠다. 코드가 직접 import하던 패키지라 devDependencies에 정식으로 넣었다.
- `bun run deploy <이름>`은 슬래시 없는 이름을 `~/note/<이름>`으로 해석한다(`script/setup.ts:22-24`). 상대 경로 임시 폴더로 배포를 확인하다 `~/note/` 아래에 폴더가 생겼고 바로 지웠다.

## Insights

- 공용 코드는 workspace 패키지여도 Bun 번들에 들어간다. 두 `main.js`에 `@minutiae/shared` 문자열이 없다.

## Watch out next time

- 배포 확인은 저장소 안 절대 경로로 한다(`bun run deploy $PWD/.tmp-vault`).
- `deploy.ts`는 `dist/`의 폴더를 모두 복사하므로 `build.ts`가 매번 `dist/`를 비운다. 이 순서를 바꾸면 지운 플러그인이 다시 배포된다.

## Follow-up

- 보관함에서 기존 `minutiae` 플러그인을 끄고 `.obsidian/plugins/minutiae/`를 지운 뒤 `minutiae-pack`, `minutiae-explorer`를 켠다.
- `.agents/skills/deploy/SKILL.md`가 옛 경로(`.obsidian/plugins/minutiae`, `.obsidian` 직접 경로 배포)를 설명한다.

## Related Docs

- [`./PLAN.md`](./PLAN.md) — 단계별 기록
- [`./INTENT.md`](./INTENT.md) — 검토한 선택지
