<div align="center">

# dsh-mcp-extras

**DeepSeek Harness용 독립 MCP 클라이언트 확장 플러그인: `stdio` 및 `streamable-http`로 MCP 프롬프트 템플릿과 알림 기반 리소스 구독 캐시 갱신을 제공합니다.**

[简体中文](README.md) | [English](README-en.md) | [繁體中文](README-zh-TW.md) | [日本語](README-ja.md) | **한국어** | [हिन्दी](README-hi.md) | [Español](README-es.md) | [Português](README-pt.md) | [Français](README-fr.md) | [Deutsch](README-de.md) | [Русский](README-ru.md)

`v0.2.1` · DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0` · Node `^24.22.3 || >=26.13.1` · [Apache-2.0](LICENSE) · [마켓 상세](docs/MARKET-en.md)

</div>

`dsh-mcp-extras`(Cordis 행 ID `perrylink-mcp-extras`)는 독립적인 `@modelcontextprotocol/client@2.2.0` 지연 영속 연결로 DSH에 `prompts/list`, `prompts/get`, `resources/subscribe`, `notifications/resources/updated` 캐시 갱신을 추가합니다. `servers`가 비어 있으면 도구를 등록하지 않습니다.

## 빠른 시작

1. DSH 워크스페이스에 설치합니다:

```bash
dsh plugin --profile <name> add dsh-mcp-extras
```

2. 프로필의 `cordis.patch.yml`에 MCP 서버를 선언합니다(전체 스키마: [docs/configuration.md](docs/configuration.md)):

```yaml
- id: perrylink-mcp-extras
  config:
    servers:
      local:
        transport: stdio
        command: node
        args: ['/abs/path/to/your-mcp-server.mjs']
```

3. 첫 실행 예시:

> `mcp_prompt_list`로 서버 `local`의 MCP 프롬프트 템플릿을 조회하거나 `mcp_resource_subscribe`로 리소스 URI를 구독해 주세요.

## 핵심 기능

- **MCP 프롬프트 템플릿**: 페이지네이션 목록 조회(`mcp_prompt_list`) 및 인자 렌더링(`mcp_prompt_get`).
- **실시간 리소스 구독 및 캐시 병합**: `mcp_resource_subscribe`로 초기 스냅샷을 저장하고 `notifications/resources/updated` 수신 시 중복 알림을 병합 갱신하며 `mcp_resource_unsubscribe`로 최종 스냅샷을 동결합니다.
- **이중 읽기 모드(`live` / `cache`)**: `mcp_resource_read`는 실시간 조회와 구독 캐시 조회를 모두 지원합니다.
- **지연 연결 및 엄격 검증**: `stdio` / `streamable-http` 지원, 미지 필드·URL 내장 자격증명·비루프백 평문 HTTP 거부.

## 명령, 도구 및 UI

`config.servers`가 비어 있지 않을 때 7개 도구를 등록합니다(독립 Web UI 없음):

| 도구명 | 주요 파라미터 | 용도 |
| --- | --- | --- |
| `mcp_extras_servers` | — | 구성된 서버, 연결 상태, 기능 및 구독 수 조회 |
| `mcp_prompt_list` | `server?`, `cursor?` | MCP 프롬프트 템플릿 목록 조회 |
| `mcp_prompt_get` | `server?`, `name`, `arguments?` | 프롬프트 템플릿 조회 및 인자 렌더링 |
| `mcp_resource_list` | `server?`, `kind?`, `cursor?` | 리소스 또는 URI 템플릿 목록 조회 |
| `mcp_resource_read` | `server?`, `uri`, `source?` | 리소스 읽기(기본 `live` 또는 `cache` 스냅샷) |
| `mcp_resource_subscribe` | `server?`, `uri` | 리소스 구독 및 초기 캐시 스냅샷 생성 |
| `mcp_resource_unsubscribe` | `server?`, `uri` | 구독 해제 및 최종 스냅샷 동결 |

## 설정

전역 예산 및 전송 설정은 `cordis.patch.yml`의 `perrylink-mcp-extras` 아래에서 구성합니다([docs/configuration.md](docs/configuration.md)):

| 키 | 기본값 | 설명 |
| --- | --- | --- |
| `servers` | `{}` | 이름별 MCP 서버 맵(`stdio` 또는 `streamable-http`) |
| `connectTimeoutMs` | `15000` | MCP 연결 수립 제한 시간(ms) |
| `requestTimeoutMs` | `30000` | 단일 MCP 요청 제한 시간(ms) |
| `closeTimeoutMs` | `5000` | 연결 종료 제한 시간(ms) |
| `maxResultChars` | `30000` | 도구 반환 텍스트 최대 문자 수 예산 |
| `maxSubscriptions` | `16` | 동시 활성 리소스 구독 최대 개수 |
| `maxListPages` | `16` | 자동 페이지네이션 최대 페이지 수 |
| `maxResponseBytes` | `8388608` | 단일 HTTP 응답 최대 바이트(8 MiB) |
| `allowInsecureHttp` | `false` | 비루프백 평문 HTTP 엔드포인트 허용 여부 |
| `promptSection` | `true` | `## MCP extras servers` 시스템 프롬프트 섹션 주입 여부 |

## 보안 경계 및 호환성

- **독립 연결 및 환경변수 정리**: DSH 내장 MCP 연결을 공유하지 않으며 `stdio` 하위 프로세스 실행 전 민감 부모 환경변수를 제거합니다.
- **HTTP 가드 및 연결 끊김 동작**: 기본 HTTPS와 루프백 HTTP만 허용하고 URL 자격증명·3xx 리다이렉트를 차단하며, 예기치 않은 연결 종료 시 구독을 `stale`로 전환하고 자동 재연결하지 않습니다.
- **호환성**: DeepSeek Harness `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1`, 런타임 의존성 `@modelcontextprotocol/client@2.2.0`([docs/family.md](docs/family.md)).

## 개발 및 라이선스

```bash
pnpm install
pnpm run check
```

[Apache-2.0](LICENSE) 라이선스로 배포됩니다. 자세한 내용은 [docs/MARKET-en.md](docs/MARKET-en.md) 및 [docs/MARKET-zh.md](docs/MARKET-zh.md)를 참고하세요.
