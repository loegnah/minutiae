# Tracker UX/UI 개선 (PRJ-12 todo 이슈 5건)

- **Finished**: 2026-12-18
- **Status**: Done
- **Result**: ISS-13·14·8·12·15를 이슈별 커밋 5개로 반영했고, 리뷰에서 나온 결함 4건을 이슈별 `fix` 커밋 3개로 고쳤다. 최종 head에서 `bunx tsc --noEmit`, `bun test`(254 pass), `bun run lint`가 통과했다. Obsidian 볼트 화면 확인은 하지 않았다.

## What went differently than expected

- ISS-13(기본 상태 backlog)과 ISS-12(대기 프로젝트 띠)가 서로를 깨뜨렸다. 띠 클릭이 상태 없이 모달을 열어 backlog 이슈가 생기고, backlog는 열린 이슈로 세지 않아 프로젝트가 띠에 남았다. 이슈별 테스트는 각각 통과했고, 여러 커밋을 묶은 리뷰에서만 드러났다.
- 탭 모델은 활성 탭 이동으로 같은 범위 탭을 둘 만들 수 있는데, 저장 데이터 파서는 같은 범위를 중복으로 보고 버렸다. 그래서 재시작하면 활성 탭이 사라졌다.
- Orca Claude worker가 저장소 밖 파일(`~/.agents/...`)을 읽으려다 권한 확인에서 멈췄다. 이후 지시서에 규칙을 직접 넣었다.

## Insights

- 기본값을 바꾸는 이슈(ISS-13)는 상태를 명시하지 않는 모든 호출자의 의미를 바꾼다. 같은 묶음의 다른 이슈가 그 호출자를 새로 만들면 둘을 함께 리뷰해야 한다.
- 시작 시 `metadataCache` frontmatter로 엔티티 존재를 판정하고 그 결과를 저장하면, 인덱싱이 덜 끝난 상태에서 데이터가 영구히 지워질 수 있다. 정리는 `whenMetadataCacheSettled`(`apps/tracker/src/store.ts`) 이후에 한다.

## Watch out next time

- `whenMetadataCacheSettled`는 비공개 API `onCleanCache`를 먼저 쓰고, 없으면 `resolved` 이벤트로 대체한다. Obsidian 업데이트에서 동작이 바뀌는지 확인한다.
- 프로젝트 검색 선택기는 Obsidian `AbstractInputSuggest`의 포커스 시 첫 행 하이라이트에 의존한다. 테스트는 mock이라 실제 키 동작은 볼트에서 확인해야 한다.

## Follow-up

- 프로젝트 칸반 카드의 Cmd/Ctrl-클릭은 새 탭이 아니라 노트를 연다. 다른 진입점(리스트 행, 그룹 제목, 엔티티 참조)과 다르다. 유지할지 사용자 결정이 필요하다.
- 볼트 배포 후 탭 바 레이아웃, 대기 프로젝트 띠, 검색 선택기 키 동작을 화면에서 확인한다.

## Related Docs

- [`./PLAN.md`](./PLAN.md) — phase-by-phase record
- [`../tracker/`](../tracker/) — 트래커 플러그인 원래 설계
