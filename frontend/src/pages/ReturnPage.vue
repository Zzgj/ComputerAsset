<template>
  <div class="page-wrap">
    <el-card shadow="never" class="intro-card">
      <div class="intro-row">
        <div>
          <div class="page-title">归还登记</div>
          <div class="page-subtitle">将「使用中」或「借用中」的电脑收回。归还时可选择设备状态：正常在库、直接转维修中或已报废；归还后使用人将清空。</div>
        </div>
        <div class="stat-chips" v-if="!loading || assets.length || pendingTotal">
          <div
            class="chip chip-use"
            :class="{ 'chip-active': searchStatus === 'in_use' }"
            role="button"
            tabindex="0"
            title="只看使用中的电脑"
            @click="pickStatus('in_use')"
            @keyup.enter="pickStatus('in_use')"
          >
            <span class="chip-label">使用中</span>
            <span class="chip-num">{{ inUseCount }}</span>
          </div>
          <div
            class="chip chip-borrow"
            :class="{ 'chip-active': searchStatus === 'borrowed' }"
            role="button"
            tabindex="0"
            title="只看借用中的电脑"
            @click="pickStatus('borrowed')"
            @keyup.enter="pickStatus('borrowed')"
          >
            <span class="chip-label">借用中</span>
            <span class="chip-num">{{ borrowedCount }}</span>
          </div>
          <div
            class="chip chip-total"
            :class="{ 'chip-active': searchStatus === 'all' }"
            role="button"
            tabindex="0"
            title="查看全部待归还电脑"
            @click="pickStatus('all')"
            @keyup.enter="pickStatus('all')"
          >
            <span class="chip-label">待归还合计</span>
            <span class="chip-num">{{ pendingTotal }}</span>
          </div>
        </div>
      </div>
    </el-card>

    <el-card shadow="never" class="table-card" v-loading="loading">
      <template #header>
        <div class="table-head">
          <span class="section-title">可归还列表</span>
          <span class="table-hint">支持按编号、使用人、资产状态筛选；点击「办理归还」选择归还后设备状态并确认</span>
        </div>
      </template>

      <div class="search-bar">
        <el-input
          v-model="searchAssetCode"
          clearable
          class="search-field"
          placeholder="电脑编号（模糊）"
          @keyup.enter="page = 1; load()"
        />
        <el-input
          v-model="searchUserName"
          clearable
          class="search-field"
          placeholder="使用人姓名（模糊）"
          @keyup.enter="page = 1; load()"
        />
        <el-select v-model="searchStatus" class="search-status" @change="page = 1; load()">
          <el-option label="全部状态" value="all" />
          <el-option label="使用中" value="in_use" />
          <el-option label="借用中" value="borrowed" />
        </el-select>
        <el-button type="primary" @click="page = 1; load()">搜索</el-button>
        <el-button @click="resetSearch">重置</el-button>
      </div>

      <el-empty
        v-if="!loading && assets.length === 0"
        :description="emptyDescription"
        :image-size="100"
      />

      <el-table v-else :data="assets" stripe border class="return-table" :empty-text="'暂无数据'">
        <el-table-column prop="assetCode" label="电脑编号" min-width="130" />
        <el-table-column prop="currentUserName" label="使用人" min-width="100" />
        <el-table-column label="状态" width="110">
          <template #default="{ row }">
            <el-tag :type="row.status === 'borrowed' ? 'warning' : 'success'" effect="light">
              {{ statusLabel(row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="园区" min-width="96">
          <template #default="{ row }">{{ row.department?.campus?.name ?? '—' }}</template>
        </el-table-column>
        <el-table-column label="部门" min-width="160" show-overflow-tooltip>
          <template #default="{ row }">{{
            row.department?.deptPathOnly ?? row.department?.name ?? '—'
          }}</template>
        </el-table-column>
        <el-table-column label="品牌/型号" min-width="160" show-overflow-tooltip>
          <template #default="{ row }">{{ [row.brand, row.model].filter(Boolean).join(' / ') || '—' }}</template>
        </el-table-column>
        <el-table-column label="操作" width="120" align="center" fixed="right">
          <template #default="{ row }">
            <el-button type="primary" @click="openReturn(row)">办理归还</el-button>
          </template>
        </el-table-column>
      </el-table>

      <div style="margin-top: 16px; display: flex; justify-content: flex-end">
        <el-pagination
          background
          layout="total, sizes, prev, pager, next"
          :total="total"
          :page-size="pageSize"
          :current-page="page"
          :page-sizes="[20, 50, 100]"
          @size-change="onSizeChange"
          @current-change="onPageChange"
        />
      </div>
    </el-card>

    <el-dialog
      v-model="dialogVisible"
      title="确认归还"
      width="520px"
      class="return-dialog"
      align-center
      destroy-on-close
    >
      <el-descriptions v-if="selected" :column="1" border size="small" class="return-desc">
        <el-descriptions-item label="电脑编号">
          <span class="emph">{{ selected.assetCode }}</span>
        </el-descriptions-item>
        <el-descriptions-item label="使用人">{{ selected.currentUserName || '—' }}</el-descriptions-item>
        <el-descriptions-item label="状态">
          <el-tag :type="selected.status === 'borrowed' ? 'warning' : 'success'" size="small">
            {{ statusLabel(selected.status) }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="园区">{{ selected.department?.campus?.name ?? '—' }}</el-descriptions-item>
        <el-descriptions-item label="部门">{{
          selected.department?.deptPathOnly ?? selected.department?.name ?? '—'
        }}</el-descriptions-item>
        <el-descriptions-item v-if="selected.department?.displayPath" label="全路径" :span="1">
          {{ selected.department.displayPath }}
        </el-descriptions-item>
      </el-descriptions>

      <el-form :model="form" label-width="96px" class="dialog-form">
        <el-form-item label="设备状态" required>
          <el-radio-group v-model="form.targetStatus">
            <el-radio-button value="in_stock">在库（可再分配）</el-radio-button>
            <el-radio-button value="in_repair">维修中</el-radio-button>
            <el-radio-button value="retired">已报废</el-radio-button>
          </el-radio-group>
          <div class="status-hint">{{ targetStatusHint }}</div>
        </el-form-item>
        <template v-if="form.targetStatus === 'in_repair'">
          <el-form-item label="故障描述" required>
            <el-input
              type="textarea"
              v-model="form.faultDescription"
              :rows="3"
              placeholder="填写故障现象，便于后续维修跟踪"
            />
          </el-form-item>
          <el-form-item label="维修商">
            <el-input v-model="form.repairVendor" placeholder="可选，留空记为「待定」" />
          </el-form-item>
        </template>
        <el-form-item label="备注">
          <el-input
            type="textarea"
            v-model="form.remark"
            :rows="4"
            :placeholder="
              form.targetStatus === 'retired'
                ? '建议填写报废原因'
                : '可选：归还说明、设备状况等'
            "
          />
        </el-form-item>
      </el-form>

      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" @click="submit" :loading="submitting">提交归还</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { apiRequest } from '../services/api'
import { ElMessage } from 'element-plus'

const loading = ref(false)
const assets = ref<any[]>([])
const total = ref(0)
const inUseCount = ref(0)
const borrowedCount = ref(0)
/** 「待归还合计」始终是使用中 + 借用中的总数，不随状态筛选变化 */
const pendingTotal = ref(0)
const page = ref(1)
const pageSize = ref(20)
const searchAssetCode = ref('')
const searchUserName = ref('')
/** 资产状态筛选：all=使用中+借用中（默认）/ in_use / borrowed */
const searchStatus = ref<'all' | 'in_use' | 'borrowed'>('all')

const hasActiveSearch = computed(
  () =>
    searchAssetCode.value.trim().length > 0 ||
    searchUserName.value.trim().length > 0 ||
    searchStatus.value !== 'all',
)

const emptyDescription = computed(() => {
  if (!hasActiveSearch.value) return '当前没有使用中或借用中的设备'
  if (searchStatus.value === 'borrowed') return '没有符合筛选条件的借用中电脑'
  if (searchStatus.value === 'in_use') return '没有符合筛选条件的使用中电脑'
  return '没有符合筛选条件的设备'
})

const dialogVisible = ref(false)
const selected = ref<any | null>(null)
/** targetStatus：归还后设备状态，in_stock=在库（默认）/ in_repair=维修中 / retired=已报废 */
const form = ref<any>({
  targetStatus: 'in_stock',
  faultDescription: '',
  repairVendor: '',
  remark: '',
})
const submitting = ref(false)

const targetStatusHint = computed(() => {
  if (form.value.targetStatus === 'in_repair')
    return '归还后直接进入维修中，并生成一条送修记录，可在资产详情页办理维修完成。'
  if (form.value.targetStatus === 'retired')
    return '归还后直接标记为已报废，资产不再参与出库与借用。'
  return '归还后回到园区「未分配」部门，可再次出库、借用或调拨。'
})

function statusLabel(status: unknown): string {
  const key = String(status ?? '')
  const map: Record<string, string> = {
    in_stock: '在库',
    waiting_pickup: '待领用',
    pending_confirmation: '待签字确认',
    in_use: '使用中',
    borrowed: '借用中',
    in_repair: '维修中',
    retired: '已报废',
  }
  return map[key] ?? key
}

async function load() {
  loading.value = true
  try {
    const baseParams = new URLSearchParams()
    const ac = searchAssetCode.value.trim()
    const un = searchUserName.value.trim()
    if (ac) baseParams.set('assetCode', ac)
    if (un) baseParams.set('userName', un)

    const listParams = new URLSearchParams(baseParams)
    // 状态筛选：默认同时看使用中与借用中；选中单一状态时只查该状态
    listParams.set(
      'statusIn',
      searchStatus.value === 'all' ? 'in_use,borrowed' : searchStatus.value,
    )
    listParams.set('page', String(page.value))
    listParams.set('pageSize', String(pageSize.value))

    const countParams = (status: string) => {
      const params = new URLSearchParams(baseParams)
      params.set('status', status)
      params.set('page', '1')
      params.set('pageSize', '1')
      return params
    }

    // 合计口径：全局（不带搜索条件），避免搜一个员工后「合计」跟着变小
    const pendingParams = new URLSearchParams()
    pendingParams.set('statusIn', 'in_use,borrowed')
    pendingParams.set('page', '1')
    pendingParams.set('pageSize', '1')

    const [data, inUseData, borrowedData, pendingData] = await Promise.all([
      apiRequest<{ items: any[]; total: number }>('/api/assets?' + listParams.toString()),
      apiRequest<{ total: number }>('/api/assets?' + countParams('in_use').toString()),
      apiRequest<{ total: number }>('/api/assets?' + countParams('borrowed').toString()),
      // 合计口径独立查询：不受 status 筛选、也不受搜索关键词影响
      apiRequest<{ total: number }>('/api/assets?' + pendingParams.toString()),
    ])
    assets.value = data.items ?? []
    total.value = data.total ?? 0
    inUseCount.value = inUseData.total ?? 0
    borrowedCount.value = borrowedData.total ?? 0
    pendingTotal.value = pendingData.total ?? 0
  } finally {
    loading.value = false
  }
}

function onPageChange(p: number) {
  page.value = p
  load()
}

function onSizeChange(s: number) {
  pageSize.value = s
  page.value = 1
  load()
}

function resetSearch() {
  searchAssetCode.value = ''
  searchUserName.value = ''
  searchStatus.value = 'all'
  page.value = 1
  load()
}

/** 点击顶部统计卡片直接切换状态筛选（再次点击已选中的卡片回到全部） */
function pickStatus(next: 'all' | 'in_use' | 'borrowed') {
  searchStatus.value = searchStatus.value === next && next !== 'all' ? 'all' : next
  page.value = 1
  load()
}

function openReturn(row: any) {
  selected.value = row
  form.value = {
    targetStatus: 'in_stock',
    faultDescription: '',
    repairVendor: '',
    remark: '',
  }
  dialogVisible.value = true
}

async function submit() {
  if (!selected.value) return
  const targetStatus = form.value.targetStatus as 'in_stock' | 'in_repair' | 'retired'
  if (targetStatus === 'in_repair' && !String(form.value.faultDescription ?? '').trim()) {
    ElMessage.warning('设备状态选择「维修中」时请填写故障描述')
    return
  }

  submitting.value = true
  try {
    const requestId = (crypto as any).randomUUID ? (crypto as any).randomUUID() : String(Date.now())
    await apiRequest('/api/operations/return', {
      method: 'POST',
      body: {
        requestId,
        assetId: selected.value.id,
        targetStatus,
        remark: form.value.remark || undefined,
        faultDescription:
          targetStatus === 'in_repair' ? form.value.faultDescription.trim() : undefined,
        repairVendor:
          targetStatus === 'in_repair' ? form.value.repairVendor.trim() || undefined : undefined,
      },
    })
    const tips: Record<string, string> = {
      in_stock: '归还成功，设备已回到在库',
      in_repair: '归还成功，设备已转入维修中',
      retired: '归还成功，设备已标记为已报废',
    }
    ElMessage.success(tips[targetStatus] ?? '归还成功')
    dialogVisible.value = false
    await load()
  } catch (e: any) {
    ElMessage.error(e?.message ?? '归还失败')
  } finally {
    submitting.value = false
  }
}

onMounted(load)
</script>

<style scoped>
.page-wrap {
  padding: 24px;
  display: grid;
  gap: 20px;
  animation: ca-fade-in 0.4s ease-out;
}

.intro-card {
  border-radius: var(--ca-radius);
}

.search-status {
  width: 132px;
}

.chip-active {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 1px;
  cursor: pointer;
}

.chip-use,
.chip-borrow,
.chip-total {
  cursor: pointer;
  transition: outline-color 0.15s ease;
}


.intro-row {
  display: flex;
  flex-wrap: wrap;
  gap: 20px;
  justify-content: space-between;
  align-items: flex-start;
}

.page-title {
  font-weight: 800;
  font-size: 20px;
  margin-bottom: 6px;
  letter-spacing: -0.01em;
  color: var(--ca-text-primary);
}

.page-subtitle {
  color: var(--ca-text-secondary);
  font-size: 13px;
  line-height: 1.6;
  max-width: 640px;
}

.stat-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.chip {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-width: 88px;
  padding: 10px 14px;
  border-radius: 10px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-blank);
}

.chip-label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-bottom: 4px;
}

.chip-num {
  font-size: 20px;
  font-weight: 800;
  line-height: 1;
  color: var(--el-text-color-primary);
}

.chip-use {
  border-color: var(--el-color-success-light-5);
  background: var(--el-color-success-light-9);
}

.chip-borrow {
  border-color: var(--el-color-warning-light-5);
  background: var(--el-color-warning-light-9);
}

.chip-total {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
}

.table-card {
  border-radius: var(--ca-radius);
}

.table-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 12px;
}

.section-title {
  font-weight: 700;
  font-size: 15px;
}

.table-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.return-table {
  border-radius: 8px;
}

.emph {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.return-desc {
  margin-bottom: 16px;
}

.dialog-form {
  margin-top: 4px;
}

.status-hint {
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}

.search-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  margin-bottom: 16px;
}

.search-field {
  width: 200px;
  max-width: 100%;
}
</style>
