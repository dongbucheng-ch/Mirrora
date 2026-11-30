<script setup lang="ts">
import { computed } from 'vue'
import { settings } from '../../stores/settings'
import SettingGroup from '../../components/ui/SettingGroup.vue'
import SettingRow from '../../components/ui/SettingRow.vue'
import Select from '../../components/ui/Select.vue'
import Toggle from '../../components/ui/Toggle.vue'

const PROTOCOLS = [
  { value: 'http', label: 'HTTP' },
  { value: 'https', label: 'HTTPS' },
  { value: 'socks5', label: 'SOCKS5' }
]

const preview = computed(() => {
  const p = settings.proxy
  const auth = p.username ? p.username + (p.password ? ':***' : '') + '@' : ''
  return p.protocol + '://' + auth + p.host + ':' + p.port
})
</script>

<template>
  <div class="page">
    <SettingGroup title="代理">
      <SettingRow title="启用代理" desc="所有模型请求都会走这个代理；本机地址可单独放行">
        <Toggle v-model="settings.proxy.enabled" />
      </SettingRow>

      <SettingRow title="协议">
        <Select
          v-model="settings.proxy.protocol"
          :options="PROTOCOLS"
          :disabled="!settings.proxy.enabled"
        />
      </SettingRow>

      <SettingRow title="主机" desc="常见：127.0.0.1（本机 Clash / V2Ray）">
        <input v-model="settings.proxy.host" class="input input--sm" spellcheck="false" />
      </SettingRow>

      <SettingRow title="端口">
        <input v-model.number="settings.proxy.port" class="input input--xs tnum" type="number" />
      </SettingRow>

      <SettingRow title="账号" desc="需要认证的代理才填">
        <input
          v-model="settings.proxy.username"
          class="input input--sm"
          spellcheck="false"
          autocomplete="off"
        />
      </SettingRow>

      <SettingRow title="密码">
        <input
          v-model="settings.proxy.password"
          class="input input--sm"
          type="password"
          autocomplete="off"
        />
      </SettingRow>

      <SettingRow
        title="本机地址直连"
        desc="127.0.0.1、localhost 等不走代理，避免本地 sidecar 被劫持"
      >
        <Toggle v-model="settings.proxy.bypassLocal" :disabled="!settings.proxy.enabled" />
      </SettingRow>

      <SettingRow title="例外域名" desc="逗号分隔，支持 *.example.com" block>
        <input
          v-model="settings.proxy.bypass"
          class="input"
          placeholder="*.internal.com, 10.0.0.0/8"
          spellcheck="false"
        />
      </SettingRow>
    </SettingGroup>

    <SettingGroup title="当前生效地址">
      <SettingRow title="代理地址" :desc="settings.proxy.enabled ? '已启用' : '未启用，请求直连'">
        <code class="code">{{ settings.proxy.enabled ? preview : '直连' }}</code>
      </SettingRow>
    </SettingGroup>
  </div>
</template>

<style scoped>
.page {
  padding: 4px 0 32px;
}

.code {
  font-family: ui-monospace, 'SF Mono', Menlo, monospace;
  font-size: 12px;
  padding: 4px 8px;
  border-radius: 6px;
  background: var(--chip);
  color: var(--text-2);
}
</style>
