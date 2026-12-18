# Netlab

Netlab 是一个虚拟化组网平台，用于企业系统仿真、网络实验和安全演练。用户可以在浏览器中配置 Windows 和 Linux 虚拟机、容器及其网络连接，部署后直接访问设备、查看运行状态和分析网络流量。

一套环境可以运行在单台服务器上，也可以分布在多个计算节点上。Web 工作台和外部系统共用同一套 API。

[下载 Linux x86-64 发布包](https://github.com/scmypapa/netlab/releases/latest/download/netlab_linux_amd64.tar.gz) · [安装与更新](docs/installation.md) · [API 文档](api/openapi.yaml) · [更新日志](https://github.com/scmypapa/netlab/releases)

## 快速安装

以下示例将主站和计算节点安装在同一台 **Ubuntu 24.04 LTS（x86-64）** 服务器上，使用本地存储。运行虚拟机需要 KVM。若计算节点本身是虚拟机，需在宿主机上开启嵌套虚拟化。

将示例中的 `10.0.0.10` 换成服务器的管理网 IPv4 地址。

```bash
IP=10.0.0.10
curl -fL -o netlab_linux_amd64.tar.gz \
  https://github.com/scmypapa/netlab/releases/latest/download/netlab_linux_amd64.tar.gz
mkdir netlab-release
tar -xzf netlab_linux_amd64.tar.gz -C netlab-release

# 安装主站
sudo bash netlab-release/scripts/install-controller.sh /etc/netlab/controller.env "$IP"

# 为本机签发证书并安装计算节点
sudo bash /opt/netlab/current/scripts/issue-node-certificate.sh "$IP" /root/netlab-node-certs
sudo bash netlab-release/scripts/install-node.sh "$IP" /root/netlab-node-certs /var/lib/netlab-node none
```

安装脚本会询问数据目录和共享存储盘。直接回车使用示例中的本地目录 `/var/lib/netlab-node`，共享存储盘保留 `none`。

1. 访问 `http://10.0.0.10:8090`，使用 `admin` 登录。初始密码由安装器随机生成，保存在 `/etc/netlab/controller.env` 的 `NETLAB_ADMIN_PASSWORD` 中。
2. 在「资源 → 计算节点」选择「接入节点」，填写节点名称和服务地址 `https://10.0.0.10:9443`。
3. 在「模板 → 资产模板」导入镜像。进入「环境」，新建空白环境，添加网段和资产，确认变更后启动。

升级已有平台时，从账号菜单打开「系统更新」。多节点部署、管理网端口、Ceph 共享存储和更新故障处理见[安装与更新](docs/installation.md)。

## 环境管理

### 模板与组网

资产模板保存单台虚拟机或容器的镜像和配置。环境模板记录各资产使用的模板、资源规格及网络连接。从同一模板创建的环境各自独立。

一个环境可以包含多个交换机和逻辑路由器，支持多网卡、静态路由和跨节点二层通信。不同路由域可使用相同的地址段。已有的物理网络可通过 LAN 或 VLAN 接入，在工作台中发现并登记的外部设备也会显示在拓扑中。

调整网卡地址、连接关系或链路参数时，草稿与运行配置分开保存。应用变更前，工作台列出受影响的资产、需要停机的设备及磁盘数据变化。带宽、时延和丢包率可在运行中调整。

用户可以在浏览器中通过 SSH、串口、VNC 或 RDP 连接设备，也可以通过 WireGuard 接入环境，或单独开放 TCP、UDP 端口。管理员按项目、环境和资产分配权限，远程连接和文件传输可分别授权。

### 虚拟机与容器

平台支持导入 QCOW2、RAW、VMDK、OVA、OVF 和 ISO 文件，也可以将配置好的虚拟机保存为资产模板。虚拟机支持 BIOS、UEFI、Secure Boot 和虚拟 TPM。系统初始化可使用 cloud-init 或 Cloudbase-Init，首次启动时还可通过 QEMU Guest Agent 写入文件。

容器支持 OCI 和 Docker 镜像。containerd 管理镜像层和容器系统盘，数据卷使用所选存储池。节点通过 cgroups 限制 CPU 和内存用量，CPU 可按 0.01 核设置。

### 存储与恢复

虚拟机支持本地目录、Btrfs 和 Ceph RBD 存储。同一节点上的实例可以共享本地基础镜像，各自的修改写入独立增量盘。使用 Ceph RBD 时，多个节点可共享同一份基础镜像，虚拟机可在接入同一存储池的节点间在线迁移。

虚拟磁盘的标称容量是来宾系统可使用的上限。工作台按实际占用统计基础镜像、实例、恢复点和留存报文，共享数据只计算一次。每个存储池分别显示本环境占用、其他环境占用和可用空间。可用空间已扣除系统预留空间和当前任务预计写入的数据量。

| 操作 | 对环境的影响 |
| --- | --- |
| 停止后再启动 | 保留系统盘和数据卷，启动后继续使用原有数据。 |
| 从恢复点还原 | 恢复到创建恢复点时的状态，之后的修改会丢失。 |
| 全面重建环境 | 系统盘和环境数据卷恢复初始内容，保留网络、地址、名称和规格。独立持久卷解除挂载，原卷数据保留。 |

恢复点可通过 Restic 去重、加密后备份到 S3 对象存储。

### 拓扑、流量与监控

拓扑有平面、空间和立体三种视图。立体视图按网段组织机柜，支持漫游和自动巡游。流量页沿已有连线显示通信方向和风险告警。选中一条通信记录即可查看对应的报文、协议字段和原始字节。

Open vSwitch 通过 IPFIX 汇总通信记录，计算节点从资产网卡采集近期报文。每个环境最多保留 **1 GiB** 的压缩报文，所有节点共用这部分空间，写满后覆盖最早的报文。支持 Wireshark 显示过滤和 PCAPNG 导出。手动抓包时可指定 BPF 过滤条件。

Suricata 使用 ET Open 规则检测流量，告警保留 30 天。关闭流量页面后，节点继续采集和检测。

[计算节点页面](docs/node-pressure.md)分别展示宿主机的实时负载和虚拟机、容器的资源分配情况，可设置 CPU 超配上限和宿主预留内存。CPU、内存、磁盘 I/O 和网卡速率每 10 秒采集一次，历史数据由 VictoriaMetrics 保存 30 天。

## 系统架构

![Netlab 技术架构。Web 工作台与外部系统访问主站，主站调度计算节点，跨节点业务流量通过 Geneve 隧道直接转发。](docs/architecture.svg)

主站检查操作权限，根据可用资源选择计算节点，通过双向 TLS（mTLS）下发任务。计算节点负责管理实例和配置网络。跨节点通信时，两端的 Open vSwitch 通过 Geneve 隧道直接转发业务流量。

| 模块 | 实现 |
| --- | --- |
| [Web 工作台](web/src/features) | 前端采用 React、TypeScript 和 Mantine，接口数据由 TanStack Query 管理。React Flow 和 ELK.js 用于平面拓扑与自动布局，Three.js 渲染立体机房。 |
| [主站](cmd/controller) | 使用 Go 实现 HTTP API、SSE 事件推送和 WebSocket 远程会话。PostgreSQL 保存环境配置、实例状态、任务和逐项执行结果。 |
| [计算节点](cmd/node) | 节点服务使用 Go 编写，通过 libvirt 管理 QEMU/KVM 虚拟机，通过 containerd 和 runc 运行容器。 |
| [虚拟网络](internal/network) | OVN 管理逻辑交换机、路由器和转发规则，Open vSwitch 执行转发。跨节点流量通过 Geneve 隧道传输。 |

启动环境时，主站将任务按节点拆分。节点并发启动虚拟机和容器，分别记录每台设备的执行结果。关闭浏览器后任务继续执行，重新进入工作台即可查看进度。

## API 接入

外部系统使用服务令牌（Service Token）访问主站。将 `NETLAB_URL` 设为主站地址，`NETLAB_TOKEN` 设为服务令牌。以下命令查询该令牌可访问的环境。

```bash
curl -fsS -H "Authorization: Bearer $NETLAB_TOKEN" "$NETLAB_URL/api/v1/environments"
```

环境启停、重建等操作异步执行。调用 `POST /api/v1/environments/{id}/actions` 后，`202 Accepted` 表示主站已受理请求。查询执行进度和逐项结果时，使用 `GET /api/v1/operations/{id}`，其中 `id` 取自响应中的任务对象。

工作台通过 `GET /api/v1/environments/{id}/events` 订阅 SSE 事件。收到运行状态变化通知后，再从 `GET /api/v1/environments/{id}/state` 读取最新状态。接口参数和返回类型见 [OpenAPI 定义](api/openapi.yaml)。

## 本地开发

在 Linux 上准备 Go 1.26、Node.js 22、pnpm 10.33.4、C 编译工具链、`libvirt-dev` 和 `libpcap-dev`。在仓库根目录执行以下命令。

```bash
pnpm --dir web install --frozen-lockfile
pnpm --dir web build
go build -o bin/netlab-controller ./cmd/controller
go build -tags libvirt_dlopen -o bin/netlab-node ./cmd/node
```

前端构建产物位于 `web/dist`。开发时运行 `pnpm --dir web dev`，Vite 监听 `5174` 端口，将 `/api` 请求转发至 `http://127.0.0.1:8090`。

使用 [Docker Compose](deploy/compose.dev.yaml) 启动 PostgreSQL 和 VictoriaMetrics，再运行后端和前端测试。Playwright 浏览器测试需要 Microsoft Edge。

```bash
docker compose -f deploy/compose.dev.yaml up -d
export NETLAB_DATABASE_URL='postgres://netlab@127.0.0.1:15433/netlab?sslmode=disable'
go test -tags libvirt_dlopen ./...
go vet -tags libvirt_dlopen ./...
pnpm --dir web test
```

本地运行 `bin/netlab-controller` 时，沿用上面的 `NETLAB_DATABASE_URL`，设置 `NETLAB_METRICS_URL=http://127.0.0.1:18428`。通过 `NETLAB_NODE_CA`、`NETLAB_NODE_CERT` 和 `NETLAB_NODE_KEY` 指定开发环境的 CA 证书、主站客户端证书和私钥路径。首次启动还需设置 `NETLAB_ADMIN_PASSWORD`。

修改 `api/openapi.yaml` 后，执行 `go generate ./api` 和 `pnpm --dir web generate:api` 同步 Go 与 TypeScript 类型。修改数据库查询后，执行 `go generate ./db` 重新生成 sqlc 代码。

## 性能测试

<details>
<summary>双节点负载与运维操作实测（v1.0.0）</summary>

以下数据来自 v1.0.0 的单轮测试。两台计算节点中有一台使用嵌套虚拟化，共部署 4 个容器和 2 台 Ubuntu 虚拟机。

每个节点有 64 个并发客户端，合计 128 个，持续请求 60 秒，每次响应 2 MiB。测试期间同时进行跨节点通信、流量观测、接口抓包和资源采集。每节点抓包上限为 256 MiB，资源采集间隔为 10 秒。

| 测量项 | 结果 |
| --- | --- |
| 请求总数 | 12,677 次，失败 0 次 |
| 综合吞吐量 | 417.97 MiB/s |
| 两节点 P95 响应时间（含完整传输） | 1,309.12 ms / 1,915.52 ms |
| 两节点内核抓包丢包数 | 162 / 18,083 |
| 环境创建与来宾服务准备 | 46.508 s |
| Ceph 共享存储上 Ubuntu 虚拟机在线迁移 | 7.97 s，迁移后 SSH 和网络正常 |
| 容器和虚拟机携带独立持久卷跨节点迁移 | 10.17 s |
| Windows Server 2025 VSS 快照与解冻 | 57.11 s |
| 双机 Windows AD 环境恢复及 Generation ID、域数据核对 | 146.18 s |

</details>

## 许可证与第三方组件

Netlab 的自有代码采用 [Apache License 2.0](LICENSE)。

QEMU/KVM、libvirt、containerd、OVN、Open vSwitch、VictoriaMetrics、Restic、Apache Guacamole、noVNC、React Flow、Suricata 和 GoFlow2 等组件遵循各自的许可证。

前端随附 Inter 和 JetBrains Mono（SIL Open Font License 1.1）、ELK.js（Eclipse Public License 2.0）和 Three.js（MIT）的许可文本及 ELK.js 来源说明。报文解析使用的 singleflight 遵循 BSD-3-Clause，许可文本随前端文件提供。
