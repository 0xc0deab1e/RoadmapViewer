# 작업과 목표 규격

공개 GitHub Issues가 원본이다. 일반 Issue와 PR은 보기에 포함하지 않는다. 본문의 독립된 줄에 선택적으로 `<!-- roadmap:v1` + JSON + `-->` 블록 하나를 둔다. 코드 울타리를 복사하지 않고 기존 서술은 보존한다. 기존 v1 블록도 그대로 읽으며 새 필드는 기본값을 가진다.

```markdown
현재 모델의 이벤트 순서와 실게임 관측을 대조한다.

<!-- roadmap:v1
{
  "id": "OBS-12",
  "kind": "task",
  "area": "전투 연구",
  "status": "planned",
  "parent": "GOAL-RULES",
  "relatedGoals": ["GOAL-PLAY"],
  "dependsOn": ["REPRO-12"],
  "externalConditions": [
    {"id":"recording","kind":"observation","description":"버전과 사건 순서가 기록된 관측이 필요하다.","state":"unmet"}
  ],
  "purpose": "같은 입력에서 행동 순서를 비교한다.",
  "acceptance": ["두 경로의 입력·사건·불일치를 재현 가능하게 기록한다."],
  "links": [{"label":"실험 설계","url":"https://github.com/example/project/pull/12"}],
  "uncertainty": "게임의 내부 처리 순서는 아직 미확인.",
  "completedAt": null
}
-->
```

| 구분 | 규칙 |
| --- | --- |
| 식별·분류 | `id`는 영문자로 시작하는 최대 40자 영문·숫자·`_.-`의 저장소별 고유값. `title` 생략 시 Issue 제목. `area`는 기술 분류로 목표가 아니다. |
| 작업 상태 | `planned`(미착수), `in_progress`, `in_review`, `done`, `on_hold`, `canceled`, `unknown`(미확인). 근거가 없으면 미착수/완료로 추정하지 않는다. |
| 계층·기여 | `parent`는 주 목표 또는 상위 작업 ID(없으면 `null`). 목표의 상위 항목은 목표여야 한다. `relatedGoals`는 다른 기여 목표의 ID 배열. 어느 쪽도 착수 조건이 아니다. |
| 선행 작업 | `dependsOn`은 완료가 필요한 직접 작업 ID 목록. 순서, 문서 참조, 함께 들어간 PR만으로 만들지 않는다. 누락·순환·완료 미확인은 차단으로 처리한다. |
| 외부 조건 | `externalConditions`의 각 항목은 고유한 `id`(작업 ID와 같은 형식), `kind`(`user_input`, `requirements`, `observation`, `external_data`, `other`), `description`, `state`(`met`, `unmet`, `unknown`), 선택적 `evidence`로 구성한다. `met`에는 확인 근거가 필수다. 충족 요청 자체에 Issue를 만들지 않는다. |
| 근거 | `purpose`, `acceptance`(검증 가능한 조건 배열), `links`(공개 HTTPS 근거의 `label`/ `url`), `uncertainty`, 선택적 `completionEvidence`를 쓴다. `done`에는 최소한 수용 조건 및 연결 근거가 있어야 한다. 다음에 갱신할 때 실제 충족 근거를 적는다. |
| 종료 | `done`은 완료로 닫고 `canceled`는 계획 없음으로 닫는다. 완료 날짜는 실제 날짜 또는 UTC 시각만 쓰며 미확인은 `null`이다. 날짜를 모른다고 완료 여부를 미확인으로 바꾸지 않는다. 잘못된 종료 근거는 진단하고 후속을 열지 않는다. |

## 목표 달성 상태

`kind: "goal"`인 항목은 작업과 다른 기준으로 평가한다. `purpose`에 범위, `acceptance`에 목표 자체의 달성 조건, `achievement: {state,evidence,unmet}`에 평가를 기록한다. 상태는 `unmet`(미달성), `partial`(부분 달성), `achieved`(달성), `needs_verification`(검증 필요)이다. `unmet` 목록에는 미충족 조건을 적는다. 목표에는 작업 의존성이나 외부 조건을 직접 달지 않는다. 필요한 작업의 외부 조건을 관리한다.

이슈 수와 달성도는 무관하다. 작업을 분해하거나 추가했다는 이유로 달성 상태를 바꾸지 않는다. 발견한 결함이 기존 근거를 깨면 해당 수용 조건과 재현 근거를 적고 평가를 바꾼다. 범위 자체가 바뀌면 Issue에 이전과 이후 범위, 바뀐 조건을 남긴다. 목표별 가중치나 전체 프로젝트 진척률을 계산하지 않는다.

## 착수 여부와 공개 스냅샷

`planned` 작업에 한해 선행 완료 및 모든 외부 조건 충족이면 `ready`, 선행 완료 후 외부 조건만 남으면 `conditional`, 선행 미완료나 관계 무결성 문제가 있으면 `blocked`다. 양쪽 사유는 동시에 보존한다. 목표·진행 중·보류·미확인·종료 작업은 `n_a`이다.

`projects.json`은 프로젝트의 ID, 공개 저장소, 상대 스냅샷 경로와 성공 시점, 수집 상태(`ok/stale/error`)를 가진다. 각 `data/<id>.json`에는 `schemaVersion:1`, `repository`, `generatedAt`, `tasks`, `diagnostics`가 있다. 공개 작업 행에는 Issue 번호·URL, `readiness`, `blockingPrerequisites`가 추가된다. 이전 주소 `roadmap.json`도 기본 프로젝트로 제공한다. 동일 ID라도 프로젝트가 다르면 별개다. 본문 전체, 댓글, 작성자나 인증 자료는 수집 결과에 넣지 않는다.

## 프로젝트 범위의 성격

기존 v1 마커에 선택 필드 `scopeType`을 둘 수 있다. 생략하면 `committed`다. 다른 값은 `research`(실험·연구 후보), `conditional`(필요 또는 전제 발생 시 검토), `deferred`(현시점 유보·미결정), `superseded`(명시적으로 대체되거나 종료된 범위)다. 문서의 축약이나 기존 작업 미발견만으로 `superseded`로 바꾸지 않는다.

목표의 `scopeItems`는 독립 Issue로 관리할 필요가 없는 명세·후보를 함께 보여주는 목록이다. 각 행에는 고유한 `title`, 해당 행의 `type`, `state`(`unmet`, `partial`, `achieved`, `needs_verification`), 근거·적용 한계·조건을 담은 `note`를 넣는다. 행의 달성 상태는 명시한 실험 범위에만 적용한다. 예를 들어 합성 성능 실험이 완료됐다고 생산 실행 경로에 적용했다는 뜻은 아니다. `scopeItems`는 작업이나 외부 착수 조건이 아니며 개수·상태로 상위 목표 달성이나 작업 착수를 계산하지 않는다.

목표 계층은 임의 깊이를 허용한다. 작업은 `parent`로 주 기여 목표에 두고 `relatedGoals`로 부 기여 목표를 연결한다. 선행 작업 관계와 외부 조건은 그대로 유지한다. 대체 범위를 기록했다는 이유로 새 실행 작업이나 대기열 항목을 만들지 않는다.

### 목표의 판단·논의 컨텍스트

목표 또는 `scopeItems` 내 개별 범위는 선택적인 `context` 객체를 가질 수 있다.
지원 키는 `uses`(활용), `foundation`(현재 기반), `limits`(현재 한계),
`questions`(탐구 질문), `approaches`(비교할 접근법), `tradeoffs`(평가 기준·제약)이다.
각 키의 값은 비어 있지 않은 문장들의 배열이며 필요한 항목만 작성한다.
공개 Issue에 기록해도 되는 정보만 사용한다. 이전 v1 스냅샷은 그대로 읽히고,
공개 스냅샷에는 허용된 키만 포함된다.

이 설명은 `achievement`, `scopeType`, 완료·착수 조건을 변경하지 않는다.
가상 하위 범위는 독립 Issue나 선행 작업이 아니며, 복사된 Markdown에서도 해당
범위의 판정과 상위 목표의 검증 근거를 분리한다. 관련 목표는 `relatedGoals`로,
문서·PR의 검증 가능한 링크는 기존 `links`에 연결한다.
