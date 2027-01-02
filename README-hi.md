<div align="center">

# dsh-mcp-extras

**DeepSeek Harness के लिए स्वतंत्र MCP क्लाइंट प्लगइन: `stdio` और `streamable-http` पर MCP प्रॉम्प्ट टेम्पलेट तथा सूचना-आधारित रिसोर्स सदस्यता कैश रिफ्रेश जोड़ता है।**

[简体中文](README.md) | [English](README-en.md) | [繁體中文](README-zh-TW.md) | [日本語](README-ja.md) | [한국어](README-ko.md) | **हिन्दी** | [Español](README-es.md) | [Português](README-pt.md) | [Français](README-fr.md) | [Deutsch](README-de.md) | [Русский](README-ru.md)

`v0.2.2` · DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0` · Node `^24.22.3 || >=26.13.1` · [Apache-2.0](LICENSE) · [मार्केट विवरण](docs/MARKET-en.md)

</div>

`dsh-mcp-extras` (Cordis पंक्ति ID `perrylink-mcp-extras`) स्वतंत्र `@modelcontextprotocol/client@2.2.0` कनेक्शन द्वारा `prompts/list`, `prompts/get`, `resources/subscribe` और `notifications/resources/updated` कैश रिफ्रेश जोड़ता है। `servers` खाली होने पर कोई टूल पंजीकृत नहीं होता।

## त्वरित शुरुआत

1. अपने DSH कार्यक्षेत्र में इंस्टॉल करें:

```bash
dsh plugin --profile <name> add dsh-mcp-extras
```

2. अपने प्रोफ़ाइल के `cordis.patch.yml` में कम से कम एक MCP सर्वर घोषित करें (विवरण: [docs/configuration.md](docs/configuration.md)):

```yaml
- id: perrylink-mcp-extras
  config:
    servers:
      local:
        transport: stdio
        command: node
        args: ['/abs/path/to/your-mcp-server.mjs']
```

3. पहला प्रॉम्प्ट आज़माएँ:

> सर्वर `local` पर `mcp_prompt_list` से उपलब्ध MCP प्रॉम्प्ट टेम्पलेट देखें या `mcp_resource_subscribe` से किसी रिसोर्स URI की सदस्यता लें।

## मुख्य क्षमताएँ

- **MCP प्रॉम्प्ट टेम्पलेट**: पेजिनेटेड सूची (`mcp_prompt_list`) और पैरामीटर रेंडरिंग (`mcp_prompt_get`)।
- **लाइव रिसोर्स सदस्यता**: `mcp_resource_subscribe` प्रारंभिक स्नैपशॉट बनाता है, `notifications/resources/updated` पर कैश ताज़ा करता है, और `mcp_resource_unsubscribe` पर अंतिम स्नैपशॉट फ्रीज़ करता है।
- **दोहरे पठन मोड (`live` / `cache`)**: `mcp_resource_read` लाइव फ़ेच और सदस्यता कैश दोनों का समर्थन करता है।
- **लेज़ी कनेक्शन व सख्त सत्यापन**: `stdio` और `streamable-http` समर्थन, अज्ञात फ़ील्ड और URL में एम्बेडेड क्रेडेंशियल अस्वीकार।

## कमांड, टूल और UI

`config.servers` गैर-खाली होने पर 7 टूल पंजीकृत करता है (कोई अलग Web UI नहीं):

| टूल | मुख्य पैरामीटर | उपयोग |
| --- | --- | --- |
| `mcp_extras_servers` | — | कॉन्फ़िगर किए गए सर्वर, स्थिति, क्षमताएँ और सदस्यता संख्या दिखाता है |
| `mcp_prompt_list` | `server?`, `cursor?` | MCP प्रॉम्प्ट टेम्पलेट सूचीबद्ध करता है |
| `mcp_prompt_get` | `server?`, `name`, `arguments?` | नामित प्रॉम्प्ट टेम्पलेट प्राप्त व रेंडर करता है |
| `mcp_resource_list` | `server?`, `kind?`, `cursor?` | रिसोर्स या URI टेम्पलेट सूचीबद्ध करता है |
| `mcp_resource_read` | `server?`, `uri`, `source?` | रिसोर्स पढ़ता है (`live` डिफ़ॉल्ट या `cache`) |
| `mcp_resource_subscribe` | `server?`, `uri` | रिसोर्स सदस्यता लेता है और प्रारंभिक कैश भरता है |
| `mcp_resource_unsubscribe` | `server?`, `uri` | सदस्यता समाप्त कर अंतिम स्नैपशॉट फ्रीज़ करता है |

## कॉन्फ़िगरेशन

सभी वैश्विक सीमाएँ और ट्रांसपोर्ट `cordis.patch.yml` में `perrylink-mcp-extras` के अंतर्गत कॉन्फ़िगर होते हैं ([docs/configuration.md](docs/configuration.md)):

| कुंजी | डिफ़ॉल्ट | विवरण |
| --- | --- | --- |
| `servers` | `{}` | नामित MCP सर्वर मैप (`stdio` या `streamable-http`) |
| `connectTimeoutMs` | `15000` | MCP कनेक्शन टाइमआउट (मिलीसेकंड) |
| `requestTimeoutMs` | `30000` | एकल MCP अनुरोध टाइमआउट (मिलीसेकंड) |
| `closeTimeoutMs` | `5000` | कनेक्शन बंद करने का टाइमआउट (मिलीसेकंड) |
| `maxResultChars` | `30000` | टूल आउटपुट के लिए अधिकतम वर्ण सीमा |
| `maxSubscriptions` | `16` | एक साथ सक्रिय सदस्यताओं की अधिकतम संख्या |
| `maxListPages` | `16` | ऑटो-पेजिनेशन में अधिकतम पृष्ठ |
| `maxResponseBytes` | `8388608` | अधिकतम HTTP प्रतिक्रिया आकार (8 MiB) |
| `allowInsecureHttp` | `false` | गैर-लूपबैक सादे HTTP की अनुमति देना |
| `promptSection` | `true` | `## MCP extras servers` सिस्टम प्रॉम्प्ट खंड जोड़ना |

## सुरक्षा सीमाएँ और संगतता

- **स्वतंत्र कनेक्शन व पर्यावरण सफाई**: DSH के अंतर्निहित MCP कनेक्शन साझा नहीं करता; `stdio` उप-प्रक्रिया से पहले संवेदनशील पर्यावरण चर हटाता है।
- **HTTP सुरक्षा व डिस्कनेक्ट व्यवहार**: डिफ़ॉल्ट रूप से HTTPS व लूपबैक HTTP अनुमत; अप्रत्याशित डिस्कनेक्ट पर सदस्यता `stale` हो जाती है और स्वतः पुनः कनेक्ट नहीं होती।
- **संगतता**: DeepSeek Harness `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1`, निर्भरता `@modelcontextprotocol/client@2.2.0` ([docs/family.md](docs/family.md))।

## विकास और लाइसेंस

```bash
pnpm install
pnpm run check
```

[Apache-2.0](LICENSE) लाइसेंस के अंतर्गत जारी। विवरण के लिए [docs/MARKET-en.md](docs/MARKET-en.md) और [docs/MARKET-zh.md](docs/MARKET-zh.md) देखें।
