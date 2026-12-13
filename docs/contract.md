# 작업 규격 v1

GitHub Issues가 작업의 원본입니다. 일반 Issue와 PR은 집계에 포함되지 않습니다. 표시할 Issue 본문에 아래 블록 하나를 독립 줄로 넣습니다. 복사할 때 코드 울타리를 제외하고, 기존 작성자의 본문과 댓글을 보존합니다.

```markdown
작업 배경을 적습니다.

<!-- roadmap:v1
{
  "id": "A12",
  "title": "내보내기 결과 검증",
  "kind": "task",
  "area": "analysis",
  "status": "planned",
  "parent": "GOAL-ANALYSIS",
  "dependsOn": ["A11"],
  "purpose": "내보낸 결과를 원본과 비교한다.",
  "acceptance": ["합성 입력으로 결과 동치를 검증한다."],
  "links": [{"label": "기술 명세", "url": "https://github.com/example/project/blob/main/docs/export.md"}],
  "uncertainty": "",
  "completedAt": null
}
-->
```

| 필드 | 의미 |
| --- | --- |
| `id` | 저장소 내의 대소문자 구분 고유 ID. 영문자로 시작하는 최대 40자의 영문·숫자와 `_.-`. Issue 번호나 표시 제목과 다르며 재사용하지 않습니다. |
| `title`, `area` | 표시 제목과 필터용 영역. 제목을 생략하면 Issue 제목을 사용합니다. |
| `kind` | 기본값 `task`. `goal`은 분류·상위 목표용이며 실행 대기열과 선행 작업 판정에 쓰지 않습니다. |
| `status` | `planned` 미착수, `in_progress` 진행, `in_review` 검수, `done` 완료, `on_hold` 보류, `canceled` 취소. |
| `parent`, `dependsOn` | 상위 목표의 ID 또는 `null`, 필요한 직접 선행 작업 ID 배열. 상위 목표는 선행 조건이 아닙니다. 미확인 의존 관계는 `uncertainty`에 기록합니다. |
| `purpose`, `acceptance` | 작업 목적과 검증할 완료 조건의 문자열 배열. |
| `links` | 공개 판단 근거. 제목인 `label`과 HTTPS `url`을 씁니다. 하나의 작업에 여러 PR을 연결할 수 있습니다. |
| `uncertainty` | 보류 사유, 불확실한 범위, 잔여 제약. 없으면 빈 문자열. |
| `completedAt` | 확인된 실제 완료일(ISO 날짜 또는 UTC 시각). 과거 작업의 소급 등록일·GitHub `closed_at`을 대신 쓰지 않습니다. 미확인 또는 미완료는 `null`. |

`done`은 완료 사유로, `canceled`는 계획 없음 사유로 닫고 나머지는 열어 둡니다. GitHub 상태와 불일치하면 진단하며 닫히지 않은 완료 상태를 `in_review`로 표시합니다. PR 병합·Issue 닫기·작업 완료는 같은 뜻이 아닙니다. `planned` 작업만 `ready`/ `blocked`로 구분합니다. 완료 근거가 있는 선행 체인만 다음 작업을 활성화합니다. 순환과 누락을 진단하고 착수를 차단합니다. 계층 순환은 표시용 연결을 끊고 중복 ID는 제외합니다. 진단은 원본 Issue에서 수정합니다.

## 스냅샷

정적 사이트는 같은 디렉터리의 `roadmap.json`을 읽습니다. 최상위 필드는 `schemaVersion: 1`, `repository`, `generatedAt`, `tasks`, `diagnostics`입니다. 항목에는 위 필드 외에 Issue를 가리키는 `issue`, `url`, 그리고 `readiness`(`ready`, `blocked`, `n_a`)가 포함됩니다.

수집기는 명시된 공개 저장소만 조회하고 게시 직전에 공개 상태를 재확인합니다. 원본 Issue 본문 전체나 댓글, 작성자 정보, 토큰을 게시하지 않습니다. 규격 블록 자체는 공개 데이터이므로 원본 로그, 개인 계정 ID, 비밀, 비공개 링크 또는 개인 사용량을 적지 않습니다.
