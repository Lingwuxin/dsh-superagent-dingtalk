# @lingwuxin/dsh-superagent-dingtalk

[English](README.md) | **简体中文**

这是一个社区维护的 dsh-superagent 钉钉 Stream Source 插件。它接收企业内部机器人收到的文本消息，将其交给宿主的 Source 与 Policy 流程处理，并向原群聊或单聊发送简洁的 Markdown 回复。

> **社区项目，非官方，仍处于实验阶段。** 本项目由 Lingwuxin 维护，不是 DeepSeek Harness、DeepSeek、钉钉或阿里巴巴的官方产品，也未获得这些组织的背书。详见 [NOTICE.md](NOTICE.md)。
>
> 本仓库**不宣称**该包已经发布到 npm，也不宣称真实钉钉端到端测试已经通过。除非你另行验证过发布产物，否则请使用下方的本地源码安装方式。

## 项目标识与宿主兼容性

| 项目 | 值 |
| --- | --- |
| 包名 | `@lingwuxin/dsh-superagent-dingtalk` |
| Cordis 插件 ID | `dsh-superagent-dingtalk` |
| Source 类型 | `dingtalk` |
| 仓库 | <https://github.com/Lingwuxin/dsh-superagent-dingtalk> |
| 许可证 | MIT；见 [LICENSE](LICENSE) 和 [NOTICE.md](NOTICE.md) |

这是一个附加插件，不是可独立运行的机器人，也不能替代 dsh-superagent。请把它安装到运行 dsh-superagent 的同一个 DeepSeek Harness 专用 Profile 中。

**兼容宿主是提供匹配实验性 `SourceRegistry` / `SourceKind` 契约的本地 dsh-superagent 版本。** 该契约属于内部实验接口，不是稳定的 DeepSeek Harness 公共插件 SDK。本仓库只携带自身需要的最小宿主结构化类型，不会打包宿主实现。仅满足 `engines.dsh` 中的 DeepSeek Harness 版本范围，并不能保证 dsh-superagent 的内部 Source 契约兼容。升级任何一方之前，都应检查目标本地宿主版本，并对构建后的插件进行外部加载测试。

当前包元数据要求 Node.js `^22.19.0 || >=24.0.0`，并在 `package.json` 中声明 DeepSeek Harness 版本范围。开发和构建使用 pnpm。

## 功能

- 建立钉钉机器人 **Stream** 长连接，这种接收模式不需要公网回调地址。
- 接收目标 `robotCode` 的非空**文本**回调。
- 只监听明确配置的群会话，并可选接收单聊消息。
- 将群回调视为 @ 消息：钉钉机器人 Stream 会在机器人被 @ 时投递群消息；插件不会读取未 @ 机器人的群消息。
- 使用宿主 Policy 中手工维护的 **staffId 白名单**；白名单为空时，任何人都不能发起工作。
- 发现近期出现过的群会话，为设置页下拉框提供选项，但不会因此授予群访问权限。
- 只把触发消息作为 Thread 上下文，并使用钉钉 Markdown 文本回复群聊或单聊。
- 必要时重连 Stream，并在凭据变化时重新读取。出站 OpenAPI 的访问令牌仅在内存中缓存。

## 从本地源码安装

先按照宿主部署指南，在专用 Profile 中安装并配置 dsh-superagent。以下示例使用 Profile 名称 `superagent`，请替换为实际名称。

DSH 使用 `dsh plugin add` 安装插件。对于源码目录，先完成构建，再传入 `link:` 包路径，这样安装不依赖 npm 发布版本：

```sh
git clone https://github.com/Lingwuxin/dsh-superagent-dingtalk.git
cd dsh-superagent-dingtalk
pnpm install
pnpm build
dsh plugin --profile superagent add "link:$PWD"
```

带 `--profile` 的命令是 `dsh plugin add` 的明确指定 Profile 形式，可避免误装到其他 Profile。Bundle 的 `cordis.patch.yml` 已声明 Cordis 插件 ID `dsh-superagent-dingtalk`，不要再添加相同 ID 的第二个条目。

如果专用 Profile 正在运行，安装后请重启，然后打开 Superagent 面板。输入凭据前，先确认 **Settings → Sources → DingTalk** 已出现。切勿把 AppSecret 本身写入 `cordis.patch.yml`、Source 设置、Ticket、Issue 或 shell 历史。

## 配置钉钉

### 1. 创建并发布机器人应用

在钉钉开发者后台：

1. 创建**企业内部应用**并添加机器人。
2. 将机器人的消息接收模式设置为 **Stream**。
3. 授予接收机器人消息以及发送群聊、单聊机器人消息所需的权限。
4. 发布应用版本，并把机器人添加到准备使用的会话中。

准备好应用的 Client ID（AppKey）、AppSecret 和 Robot Code。宿主还需要能够访问钉钉 Stream 服务和 `https://api.dingtalk.com`。

### 2. 将 AppSecret 存入权限为 0600 的文件

Source 设置中只能填写密钥文件的**绝对路径**。在 POSIX 系统上，应创建只有所有者可读写的普通文件。例如，将 `/home/me` 和状态目录替换为专用宿主账户适用的路径：

```sh
install -d -m 700 /home/me/.dsh/state/superagent
install -m 600 /dev/null /home/me/.dsh/state/superagent/dingtalk-client-secret
printf 'DingTalk AppSecret: '; IFS= read -r -s secret; printf '\n'
printf '%s' "$secret" > /home/me/.dsh/state/superagent/dingtalk-client-secret
unset secret
```

POSIX 读取器会拒绝带用户组或其他用户权限位的文件、非普通文件、空文件、过大文件和符号链接。已有密钥文件可按需执行 `chmod 600`。Windows 上应配置等效的所有者专用 ACL；POSIX 权限位检查不能替代 Windows 访问控制。

插件从该文件读取 AppSecret，用于 Stream 认证和出站令牌请求。Channel 地址保存的是文件路径，不是密钥值；插件不会主动把密钥写入 Ticket 或日志。应将密钥文件、其父目录、宿主状态和备份都作为敏感数据保护。如怀疑泄露，请在钉钉后台轮换 AppSecret。

### 3. 填写 Source 设置

打开 **Settings → Sources → DingTalk**，配置：

| 字段 | 是否必填 | 内容 |
| --- | --- | --- |
| Client ID（AppKey） | 是 | 企业内部应用的 AppKey |
| Client Secret file | 是 | AppSecret 所有者专用文件的绝对路径 |
| Robot Code | 是 | 已发布机器人的 Robot Code |
| Chats | 使用群聊时必填 | 明确允许接收的群 `conversationId` 列表，可附显示名称 |
| Direct messages | 否 | 默认关闭；允许白名单用户通过单聊发起工作时单独开启 |

保存设置，并确认钉钉 Source 进入 ready/已连接状态，再开始发现群会话。

### 4. 发现并明确选择每个群

对每个目标群执行：

1. 在该钉钉群中发送一条文本消息，**@ 机器人一次**。
2. 在 **Settings → Sources → DingTalk → Chats** 中点击 **Refresh discovered chats**。
3. 从 **Choose a discovered chat** 下拉框中选择返回的会话，通常不需要手工填写 `conversationId`。
4. 保存该行；如有需要，可添加或修正可选的显示名称。

发现功能只记录回调中的会话 ID、标题和最后出现时间，以便设置界面提供名称。**发现不等于授权，也不会扩大接收范围。** 只有选择并保存会话后，对应群才会被监听。单聊不会加入群发现列表。

### 5. 逐个授权 staffId

打开 **Policy → On each Source → DingTalk**，添加每个允许发起工作的人员的钉钉 `staffId`。显示名称只是可选标签，真正的授权身份是 `staffId`。

- 群聊请求：白名单成员在已配置群中 @ 机器人。
- 单聊请求：白名单成员直接给机器人发消息，且已开启 **Direct messages**。
- 不在白名单中的发送者、未配置的群、已禁用的单聊范围或已禁用的 Source，都不能通过此插件发起工作。
- 插件**不会自动枚举成员或同步名单**。请手工审查和维护 staffId 白名单。移除群或关闭单聊后，也会阻止向当前接收范围之外的地址发送新回复。

## 消息行为与当前限制

### 仅支持文本

入站回调必须为 `msgtype: "text"` 且文本非空，其他消息类型会被忽略。出站确认、通知和回复使用钉钉 `sampleMarkdown` 消息类型，发送到原群聊或原单聊发送者。

出站文本刻意保持简洁：

- 最多 **100 个类词片段**，使用 `Intl.Segmenter('zh', { granularity: 'word' })` 计算。
- Markdown 文本最多 **5000 个 UTF-8 字节**。
- 超限消息会被拒绝，不会拆成多条钉钉消息。

宿主自身的提示词和消息大小限制仍然适用。支持 Markdown 不代表支持附件或媒体。

### 不支持历史、媒体、自动成员同步或深链

当前版本刻意只实现窄范围适配：

- **无聊天历史：** 不查询或恢复会话历史，包括断连期间错过的消息。评估只接收当前触发消息，状态标记为 `current_message_only`。
- **无媒体：** 不处理图片、文件、音频、视频和其他非文本回调，也不下载或上传媒体。
- **不自动枚举成员：** 不能通过群成员生成或同步 Policy 白名单。
- **无原消息深链：** 回调不会提供钉钉消息 URL。面板可以引用已保存的 Trigger，但不能通过插件提供的深链打开原消息。
- **无接收全群消息模式：** 当前使用的机器人 Stream 契约只投递 @ 机器人的群回调，不提供未 @ 机器人的完整群消息流。

### 出站重试可能产生重复回复

这里使用的钉钉机器人群聊、单聊发送接口没有通用出站幂等键。如果钉钉已接受回复，但 HTTP 响应丢失或结果不明确，宿主重试后，钉钉可能重复显示同一条回复。**插件不保证出站 exactly-once。** 手工重发结果不明确的消息前，请先检查目标会话。稳定的入站 Trigger ID 有助于宿主对重复回调去重，但不能让出站 OpenAPI 发送具备幂等性。

## 执行环境

对于来自钉钉的工作，Source 会向宿主执行环境声明：

| 变量 | 含义 |
| --- | --- |
| `DSH_SUPERAGENT_DINGTALK_BOT` | 配置的 Robot Code |
| `DSH_SUPERAGENT_DINGTALK_CONVERSATION` | 发起工作的会话 ID；其他来源的 Ticket 中为空 |

这些值用于标识集成和会话，都不是授权令牌。

## 验证与发布检查

在源码目录运行本地静态检查和测试：

```sh
pnpm check
```

该命令执行类型检查、单元测试和构建。测试使用内存/伪造的 Stream 客户端和模拟 HTTP 响应。**它们不是真实钉钉 Stream/OpenAPI 端到端测试，本文也不宣称此类 E2E 已完成。**

实际发布前，还应在源码目录之外验证打包/构建产物，将其加载到目标本地 dsh-superagent Profile，并记录宿主版本和结果。如果进行真实 E2E，应测试真实机器人的 Stream 重连、群发现与范围控制、单聊、staffId 拒绝/放行，以及群聊和单聊回复，同时不得把真实密钥写入测试输出。单元测试成功不能作为 npm 已发布、具有 registry provenance 或兼容真实服务的证据。

## 故障排查

| 现象 | 检查项 |
| --- | --- |
| 钉钉 Source 未出现 | 确认插件与 dsh-superagent 安装在同一 Profile，构建后的 `lib` 存在，且宿主实验性 Source 契约与当前插件版本匹配 |
| Stream 无法连接 | 检查 Client ID、Robot Code、密钥文件绝对路径、已发布的 Stream 模式、应用凭据和出站网络 |
| 密钥文件被拒绝 | 使用普通文件，通过 `chmod 600` 移除用户组和其他用户权限，避免 POSIX 符号链接，并确保文件含非空 AppSecret |
| 没有发现任何群 | 在 Source 已连接时向正确机器人发送文本 @ 消息，然后点击 **Refresh discovered chats** |
| @ 后没有产生工作 | 确认消息为文本、群已保存到 Chats（或已开启单聊）、发送者的准确 staffId 已加入白名单、Source 已启用，且宿主处理未暂停 |
| 设置变化后回复停止 | 确认原群/单聊范围以及当前 Client ID、Robot Code 仍与保存的回复地址匹配 |
| 回复出现两次 | 这是已知的结果不明确重试限制；检查宿主投递错误，在确认结果前不要额外手工发送 |

宿主级安装、执行和进程隔离请参阅 dsh-superagent 部署文档。本插件不会对宿主进程进行沙箱隔离。

## 安全、支持与许可证

- 按 [SECURITY.md](SECURITY.md) 私下报告漏洞。
- 普通缺陷和功能请求使用 [GitHub Issues](https://github.com/Lingwuxin/dsh-superagent-dingtalk/issues)；切勿附上 AppSecret、访问令牌、私密消息内容或个人数据。
- 变更记录见 [CHANGELOG.md](CHANGELOG.md)。
- 版权和第三方声明见 [LICENSE](LICENSE) 与 [NOTICE.md](NOTICE.md)。
