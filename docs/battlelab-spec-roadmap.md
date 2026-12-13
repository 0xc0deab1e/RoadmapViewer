# BattleLab 명세 기반 전체 로드맵

[Pages](https://0xc0deab1e.github.io/RoadmapViewer/?project=battlelab)와 [BattleLab Issues](https://github.com/0xc0deab1e/BattleLab/issues)가 현재 목표·작업을 보여준다. 이 문서와 [항목별 근거 매핑](../audit/spec-coverage/index.json)은 조사 기준을 재검토하기 위한 기록이며, 실행 데이터의 두 번째 원본이 아니다.

## 원본 범위와 선택 규칙

- [최초 프로젝트 트리](https://github.com/0xc0deab1e/BattleLab/tree/217795fc907e24d15dd02f23ce4a07dbb5145478)와 [현재 확인점](https://github.com/0xc0deab1e/BattleLab/tree/fc435a616a643a7afdd35ded20e8d6a7f8ed41ef)의 README, project_spec, ROADMAP, ARCHITECTURE를 비교했다. 이 네 파일과 ADR을 바꾼 고유 커밋 67개를 전체 도달 이력 314개에서 추적하고, 필요한 전환의 내용을 대조했다.
- [ADR 21개](https://github.com/0xc0deab1e/BattleLab/tree/fc435a616a643a7afdd35ded20e8d6a7f8ed41ef/docs/adr), 실행·분석·Import·최적화·UX 명세, R1–R4 연구, 게임 규칙 가설과 [D7 통합 blocker](https://github.com/0xc0deab1e/BattleLab/blob/fc435a616a643a7afdd35ded20e8d6a7f8ed41ef/content/packs/outerplane/observations/d7-blocker-registry.csv)를 대조했다. 제목만 세지 않고 초기·현재 표, 리스트, 본문 속 조건과 선택지를 개별 매핑했다.
- 핵심 문서에서 내용이 줄었다고 폐기로 취급하지 않았다. 예를 들어 계정 전체 스냅샷·증분/충돌 처리, 동적 상태 접근, 외부 자료 사용 경계, EC2 사양/OS/인증은 현재 성격을 분리해 유지했다. 반대로 BattleLab 범위 밖으로 이동한 [Codex 사용량 수집](https://github.com/0xc0deab1e/BattleLab/pull/201)이나 대체된 실행 기본값은 활성 목표로 복원하지 않았다. DTO/외부 DSL의 도입 시점 미결정을 현재의 호환 정책 미결정과 구분했다.

## 목표 계층과 달성 기준

| 근본 목적 | 하위 결과의 예 | 판단 |
| --- | --- | --- |
| [실사용 분석](https://github.com/0xc0deab1e/BattleLab/issues/369) | 편성 입력→전투/기보→질문과 반례→스탯·장비·파티 결정, 공개·계정 입력, 저장 복원 및 기기 간 접근 | 로컬 분석 기반은 존재. 실제 플레이 질문, 표시 스탯 대조와 원격 운영 실증은 별도 |
| [게임 규칙 연구](https://github.com/0xc0deab1e/BattleLab/issues/370) | 처리 순서→행동 원인/반응·자원/체인, 피해·상태·생존·모드, 출처와 콘텐츠 정합성 | 구현·합성 검증·원본값·실측을 구분. 모든 스킬이나 모드가 실제 게임과 동일하다고 추정하지 않음 |
| [기술 탐구](https://github.com/0xc0deab1e/BattleLab/issues/371) | 순수 상태 모델·DSL/IR, 자료구조·반복 상태, 탐색, 성능 검증 및 실행 호스트 | 대표 엔진은 달성. 넓어진 목표에서 실제 분석 경로의 비용과 최적화 근거가 부족해 부분 달성 |

목표에 기여하는 기존 작업은 주 상위 목표와 관련 목표를 통해 재사용했다. [G-ENGINE](https://github.com/0xc0deab1e/BattleLab/issues/226)은 기준 상태 전이와 결정론·호스트 회귀의 달성을 유지한다. [G-ANALYSIS](https://github.com/0xc0deab1e/BattleLab/issues/227)는 검증된 유한 탐색·선언 질문 영역에서 달성이고, 정책 연구/장시간 분석의 선택 후보는 별도다. [GOAL-TECH](https://github.com/0xc0deab1e/BattleLab/issues/371)는 기준 엔진이 없어졌거나 SIMD/MCTS가 미구현이라서가 아니라, 넓어진 실제 경로 측정·적용 근거 조건에 따라 재평가했다. 하위 노드 수는 상태 평가에 사용하지 않았다.

- R1 IR 접기에는 의미론 보존 한계가 있다. R2의 SIMD·링 버퍼 등 마이크로벤치와 R4의 MCTS·빔·알파베타 등 합성 트리는 **실험 증거**이며 제품 엔진에 일반 채택했다는 뜻이 아니다. R3 고정 스케줄러와 제한적 AP 집계는 전체 상태 메모화·반복 콤보 최적화로 일반화하지 않는다.
- PostgreSQL, GraphQL, CQRS, 자동 호스트 선택, 분산 실행·작업 큐, 자동 데이터 갱신·승인은 실제 필요나 정책이 확인된 후 판단한다. 별도 후보/유보 표시가 개발 착수 승인을 뜻하지 않는다.
- 게이지·반응·한계값, 인게임 스탯, 독립 수집과 기기 간 접근은 외부 증거/결정이 남아 있다. 기존 외부 조건을 보존하며 새로운 외부 입력 Issue는 만들지 않았다.

## 검증 자료 읽는 방법

[매핑 인덱스](../audit/spec-coverage/index.json)와 [대응표 파일](../audit/spec-coverage)의 각 조각은 원본 URL·절, 요구/후보, 목표와 기존 작업 ID, 반영 상태·증거·불확실성을 보존한다. 동일한 요구를 최초·현재 문서에서 각각 추적하거나 둘 이상의 목표로 연결할 수 있다. 행 수는 고유 기능 수나 기능 달성률이 아니다. 포함된 D7 세부 183행의 해결/부분/열림은 고정 CSV의 상태를 인용한 것이며 신규 인게임 검증이 아니다.

```sh
node scripts/snapshot.mjs
node scripts/check-coverage.mjs site/data/battlelab.json audit/spec-coverage/index.json
```

자동 검사는 대상 ID·중복·사유 누락과 스냅샷의 일치를 확인한다. 상태 의미와 원본 맥락은 항목별 증거를 따라 검수한다. BattleLab 제품 트리에는 RoadmapViewer 전용 파일을 추가하지 않았다.
