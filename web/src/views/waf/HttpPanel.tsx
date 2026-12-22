// HTTP 防护：CC 限流（waf.l7.*）与流量规则 P1（waf.l7.p1*）两个独立分区。
// 两者都写宿主 nginx 片段、都经 root-action 通道，但状态 / 表单 / 确认 / 结果各自一套，互不合并。
import L7Section from './L7Section'
import P1Section from './P1Section'
import { Notice } from './ui'

interface HttpPanelProps {
  generation: number
  onChanged: () => void
}

export default function HttpPanel(props: HttpPanelProps) {
  return (
    <div class="waf-http">
      <Notice tone="info" title="HTTP 层防护由 nginx 承担，和上面的 nft 数据面互不影响">
        <p>
          CC 限流与 P1 流量规则都会写 /etc/nginx/conf.d 下的片段，并经过「写入 → nginx -t → nginx -T →
          reload」四道门；任一步失败会按操作前内容回滚，不会把「命令执行过」当成「防护已生效」。
        </p>
        <p>这些动作需要 kore 以 root 运行（systemd unit 内 User=root），插件进程自身不提权。</p>
      </Notice>
      <L7Section generation={props.generation} onChanged={props.onChanged} />
      <P1Section generation={props.generation} onChanged={props.onChanged} />
    </div>
  )
}
