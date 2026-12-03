<template>
  <div class="page-wrap">
    <el-card shadow="never" class="intro-card">
      <div class="page-title">出库 / 借用</div>
      <div class="page-subtitle">
        办理在库设备的直接领用、分配待领用、临时借出，以及待领用确认与取消分配。按下方页签切换流程。
      </div>
    </el-card>

    <el-card shadow="never" class="main-card">
      <el-alert
        v-if="onePersonOneDeviceEnabled"
        type="warning"
        :closable="false"
        show-icon
        class="policy-alert"
        title="已开启「一人一机」规则：出库与借出时，若使用人名下已有在领用/借用等状态的电脑，系统将提示冲突；您仍可选择继续办理。"
      />

      <el-tabs v-model="activeTab" class="stock-tabs">
        <el-tab-pane label="出库（直接领用）" name="check_out">
          <div class="tab-panel">
            <p class="tab-desc">从在库状态发起领用并生成签字二维码；目标园区由所选部门决定。</p>
            <el-form label-width="100px" class="op-form">
              <el-form-item label="在库电脑" required>
                <el-select
                  v-model="checkOut.assetId"
                  placeholder="搜索电脑编号或配置"
                  filterable
                  class="field-full"
                >
                  <el-option
                    v-for="a in inStockAssets"
                    :key="a.id"
                    :label="`${a.assetCode} · ${a.brand}/${a.model}`"
                    :value="a.id"
                  />
                </el-select>
              </el-form-item>
              <el-form-item label="领用人" required>
                <div class="field-full">
                  <EmployeePicker
                    v-model:employee-id="checkOut.employeeId"
                    v-model:user-name="checkOut.userName"
                    :campus-id="checkOutCampusId"
                    :departments="departments"
                    :campuses="campuses"
                  />
                </div>
              </el-form-item>
              <el-form-item label="部门" required>
                <div class="field-full">
                  <DepartmentCascader
                    v-model="checkOut.departmentId"
                    :departments="departments"
                    :campuses="campuses"
                  />
                </div>
              </el-form-item>
              <el-form-item label="备注">
                <el-input
                  type="textarea"
                  v-model="checkOut.remark"
                  placeholder="可选"
                  :rows="3"
                  class="field-wide"
                />
              </el-form-item>
              <el-form-item>
                <el-button
                  type="primary"
                  size="large"
                  :loading="submitting"
                  @click="doCheckOut"
                  :disabled="!checkOut.assetId || !checkOut.userName || !checkOut.departmentId"
                >
                  确认出库
                </el-button>
              </el-form-item>
            </el-form>
          </div>
        </el-tab-pane>

        <el-tab-pane label="分配（待领用）" name="assign">
          <div class="tab-panel">
            <p class="tab-desc">设备先进入待领用；确认领用后还需扫码签字，签字完成才变为使用中。</p>
            <el-form label-width="100px" class="op-form">
              <el-form-item label="在库电脑" required>
                <el-select
                  v-model="assign.assetId"
                  placeholder="搜索电脑编号或配置"
                  filterable
                  class="field-full"
                >
                  <el-option
                    v-for="a in inStockAssets"
                    :key="a.id"
                    :label="`${a.assetCode} · ${a.brand}/${a.model}`"
                    :value="a.id"
                  />
                </el-select>
              </el-form-item>
              <el-form-item label="领用人" required>
                <div class="field-full">
                  <EmployeePicker
                    v-model:employee-id="assign.employeeId"
                    v-model:user-name="assign.userName"
                    :campus-id="assignCampusId"
                    :departments="departments"
                    :campuses="campuses"
                  />
                </div>
              </el-form-item>
              <el-form-item label="部门" required>
                <div class="field-full">
                  <DepartmentCascader
                    v-model="assign.departmentId"
                    :departments="departments"
                    :campuses="campuses"
                  />
                </div>
              </el-form-item>
              <el-form-item label="备注">
                <el-input
                  type="textarea"
                  v-model="assign.remark"
                  placeholder="可选"
                  :rows="3"
                  class="field-wide"
                />
              </el-form-item>
              <el-form-item>
                <el-button
                  type="primary"
                  size="large"
                  :loading="submitting"
                  @click="doAssign"
                  :disabled="!assign.assetId || !assign.userName || !assign.departmentId"
                >
                  确认分配
                </el-button>
              </el-form-item>
            </el-form>
          </div>
        </el-tab-pane>

        <el-tab-pane label="借出" name="lend">
          <div class="tab-panel">
            <p class="tab-desc">
              临时借出至借用中状态，需填写预计归还日期（默认按系统配置的借用天数推算，可在系统配置中修改）。
            </p>
            <el-form label-width="100px" class="op-form">
              <el-form-item label="在库电脑" required>
                <el-select
                  v-model="lend.assetId"
                  placeholder="搜索电脑编号或配置"
                  filterable
                  class="field-full"
                >
                  <el-option
                    v-for="a in inStockAssets"
                    :key="a.id"
                    :label="`${a.assetCode} · ${a.brand}/${a.model}`"
                    :value="a.id"
                  />
                </el-select>
              </el-form-item>
              <el-form-item label="借用人" required>
                <div class="field-full">
                  <EmployeePicker
                    v-model:employee-id="lend.employeeId"
                    v-model:user-name="lend.userName"
                    :campus-id="lendCampusId"
                    :departments="departments"
                    :campuses="campuses"
                  />
                </div>
              </el-form-item>
              <el-form-item label="部门" required>
                <div class="field-full">
                  <DepartmentCascader
                    v-model="lend.departmentId"
                    :departments="departments"
                    :campuses="campuses"
                  />
                </div>
              </el-form-item>
              <el-form-item label="预计归还" required>
                <el-date-picker
                  v-model="lend.expectedReturnDate"
                  type="date"
                  placeholder="选择日期"
                  value-format="YYYY-MM-DD"
                  class="field-date"
                />
              </el-form-item>
              <el-form-item label="备注">
                <el-input
                  type="textarea"
                  v-model="lend.remark"
                  placeholder="可选"
                  :rows="3"
                  class="field-wide"
                />
              </el-form-item>
              <el-form-item>
                <el-button
                  type="primary"
                  size="large"
                  :loading="submitting"
                  @click="doLend"
                  :disabled="
                    !lend.assetId ||
                    !lend.userName ||
                    !lend.departmentId ||
                    !lend.expectedReturnDate
                  "
                >
                  确认借出
                </el-button>
              </el-form-item>
            </el-form>
          </div>
        </el-tab-pane>

        <el-tab-pane label="待领用操作" name="pickup">
          <div class="tab-panel">
            <p class="tab-desc">对「待领用」资产确认领用并生成签字二维码，或取消分配退回在库。</p>
            <el-form label-width="100px" class="op-form">
              <el-form-item label="待领用电脑" required>
                <el-select
                  v-model="pickup.assetId"
                  placeholder="搜索编号或领用人"
                  filterable
                  class="field-full"
                >
                  <el-option
                    v-for="a in waitingPickupAssets"
                    :key="a.id"
                    :label="`${a.assetCode} → ${a.currentUserName || '—'}`"
                    :value="a.id"
                  />
                </el-select>
              </el-form-item>
              <el-form-item label="备注">
                <el-input
                  type="textarea"
                  v-model="pickup.remark"
                  placeholder="可选"
                  :rows="3"
                  class="field-wide"
                />
              </el-form-item>
              <el-form-item>
                <div class="btn-group">
                  <el-button
                    type="primary"
                    size="large"
                    :loading="submitting"
                    @click="doPickUp"
                    :disabled="!pickup.assetId"
                  >
                    确认领用
                  </el-button>
                  <el-button
                    type="danger"
                    plain
                    size="large"
                    :loading="submitting"
                    @click="doCancelAssign"
                    :disabled="!pickup.assetId"
                  >
                    取消分配
                  </el-button>
                </div>
              </el-form-item>
            </el-form>
          </div>
        </el-tab-pane>
      </el-tabs>
    </el-card>

    <el-dialog v-model="qrDialogVisible" title="领用签名确认" width="400px" align-center>
      <div class="qr-dialog-body">
        <p class="qr-hint">请让领用人使用手机扫描二维码，核对信息后手写签名确认</p>
        <div v-if="hasExternalUrl" class="qr-mode-toggle">
          <el-radio-group v-model="linkMode" @change="onLinkModeChange" size="small">
            <el-radio-button value="internal">内网</el-radio-button>
            <el-radio-button value="external">外网</el-radio-button>
          </el-radio-group>
        </div>
        <img v-if="qrDataUrl" :src="qrDataUrl" alt="签名二维码" class="qr-image" />
        <div class="qr-link">
          <el-input :model-value="qrSignUrl" readonly size="small">
            <template #append>
              <el-button @click="copyLink">复制链接</el-button>
            </template>
          </el-input>
        </div>
      </div>
      <template #footer>
        <el-button @click="qrDialogVisible = false">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import QRCode from 'qrcode'
import { apiRequest } from '../services/api'
import { ElMessage, ElMessageBox } from 'element-plus'
import DepartmentCascader from '../components/DepartmentCascader.vue'
import EmployeePicker from '../components/EmployeePicker.vue'
import { getBaseUrlForMode, loadExternalBaseUrl, getCachedExternalBaseUrl } from '../lib/publicBaseUrl'
import { copyTextToClipboardWithToast } from '../lib/clipboard'
import { formatDepartmentDisplayLabel } from '../lib/departmentDisplay'

const activeTab = ref('check_out')
const submitting = ref(false)
const qrDialogVisible = ref(false)
const qrDataUrl = ref('')
const qrSignUrl = ref('')
const linkMode = ref<'internal' | 'external'>('internal')
const hasExternalUrl = ref(false)

// 存储生成二维码所需的原始参数，切换内外网时重新生成
const qrParams = ref<{ recordId: number; assetCode: string; userName: string; departmentLabel: string; remark: string } | null>(null)

const campuses = ref<Array<{ id: number; name: string; sortOrder: number }>>([])
const departments = ref<any[]>([])
const inStockAssets = ref<any[]>([])
const waitingPickupAssets = ref<any[]>([])

const onePersonOneDeviceEnabled = ref(false)
const defaultBorrowDays = ref(7)

const checkOut = reactive<any>({
  assetId: null,
  employeeId: null,
  userName: '',
  departmentId: null,
  remark: '',
})
const assign = reactive<any>({
  assetId: null,
  employeeId: null,
  userName: '',
  departmentId: null,
  remark: '',
})
const lend = reactive<any>({
  assetId: null,
  employeeId: null,
  userName: '',
  departmentId: null,
  expectedReturnDate: null,
  remark: '',
})
const pickup = reactive<any>({ assetId: null, remark: '' })

function deriveCampusIdFromAssetOrDept(
  assetId: number | null,
  departmentId: number | null,
): number | null {
  // 目标部门是业务上下文：允许通过切换部门办理跨园区领用。
  if (departmentId) {
    const dept = departments.value.find((d) => d.id === departmentId)
    if (dept?.campusId) return dept.campusId
  }
  if (assetId) {
    const asset = inStockAssets.value.find((a) => a.id === assetId)
    const cid = asset?.department?.campusId ?? asset?.department?.campus?.id
    if (typeof cid === 'number') return cid
  }
  return null
}

const checkOutCampusId = computed(() =>
  deriveCampusIdFromAssetOrDept(checkOut.assetId, checkOut.departmentId),
)
const assignCampusId = computed(() =>
  deriveCampusIdFromAssetOrDept(assign.assetId, assign.departmentId),
)
const lendCampusId = computed(() => deriveCampusIdFromAssetOrDept(lend.assetId, lend.departmentId))

function resetSelectedEmployee(form: { employeeId: number | null; userName: string }) {
  form.employeeId = null
  form.userName = ''
}

watch(checkOutCampusId, (next, previous) => {
  if (previous != null && next !== previous) resetSelectedEmployee(checkOut)
})
watch(assignCampusId, (next, previous) => {
  if (previous != null && next !== previous) resetSelectedEmployee(assign)
})
watch(lendCampusId, (next, previous) => {
  if (previous != null && next !== previous) resetSelectedEmployee(lend)
})

function formatYmd(d: Date) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function addDays(date: Date, days: number) {
  const d = new Date(date)
  d.setDate(d.getDate() + days)
  return d
}

async function loadConfig() {
  try {
    const data = await apiRequest<{ items: Array<{ configKey: string; configValue: string }> }>(
      '/api/config',
    )
    const map = new Map(data.items.map((x) => [x.configKey, x.configValue]))

    const one = map.get('one_person_one_device')
    onePersonOneDeviceEnabled.value = one === 'true' || one === '1'

    const days = Number(map.get('default_borrow_days') ?? '7')
    defaultBorrowDays.value = Number.isFinite(days) ? days : 7
  } catch (_e) {
    onePersonOneDeviceEnabled.value = false
    defaultBorrowDays.value = 7
  }
}

async function ensureDefaultLendDate() {
  if (lend.expectedReturnDate) return
  lend.expectedReturnDate = formatYmd(addDays(new Date(), defaultBorrowDays.value))
}

async function findUserAssetsConflicts(userName: string) {
  const [inUse, waiting, borrowed] = await Promise.all([
    apiRequest<{ items: any[] }>(`/api/assets?status=in_use&page=1&pageSize=100`),
    apiRequest<{ items: any[] }>(`/api/assets?status=waiting_pickup&page=1&pageSize=100`),
    apiRequest<{ items: any[] }>(`/api/assets?status=borrowed&page=1&pageSize=100`),
  ])
  const all = [...(inUse.items ?? []), ...(waiting.items ?? []), ...(borrowed.items ?? [])]
  const u = userName.trim()
  return all.filter((a) => String(a.currentUserName ?? '') === u)
}

async function loadDepartments() {
  const [d, c] = await Promise.all([
    apiRequest<{ items: any[] }>('/api/departments'),
    apiRequest<{ items: any[] }>('/api/campuses'),
  ])
  departments.value = d.items ?? []
  campuses.value = c.items ?? []
}

async function loadAssets() {
  const [inStock, waiting] = await Promise.all([
    apiRequest<{ items: any[] }>('/api/assets?status=in_stock&page=1&pageSize=50'),
    apiRequest<{ items: any[] }>('/api/assets?status=waiting_pickup&page=1&pageSize=50'),
  ])
  inStockAssets.value = inStock.items ?? []
  waitingPickupAssets.value = waiting.items ?? []
}

function uuid() {
  return (crypto as any).randomUUID ? (crypto as any).randomUUID() : String(Date.now())
}

async function copyLink() {
  await copyTextToClipboardWithToast(qrSignUrl.value, '链接已复制')
}

function resolveRecordIdFromOpResult(result: any): number | undefined {
  if (!result || typeof result !== 'object') return undefined
  const id = result.assetRecord?.id ?? result.assetRecordId
  return typeof id === 'number' && Number.isFinite(id) ? id : undefined
}

async function showSignQr(
  recordId: number | undefined,
  assetCode: string,
  userName: string,
  departmentLabel: string,
  remark: string,
) {
  if (!recordId) {
    ElMessage.warning('未获取到签名记录编号，请从资产详情页复制签名链接')
    return
  }
  qrParams.value = { recordId, assetCode, userName, departmentLabel, remark }
  // 默认内网模式
  linkMode.value = 'internal'
  await regenerateQr()
}

async function regenerateQr() {
  if (!qrParams.value) return
  const { recordId, assetCode, userName, departmentLabel, remark } = qrParams.value
  const baseUrl = getBaseUrlForMode(linkMode.value)
  let signToken = ''
  try {
    const tk = await apiRequest<{ token: string }>(`/api/operations/sign-token/${recordId}`)
    signToken = tk.token ?? ''
  } catch {
    // token 获取失败时仍生成链接，由后端决定是否拒绝（严格模式下会 403）
  }
  const params = new URLSearchParams({
    recordId: String(recordId),
    assetCode,
    userName,
    department: departmentLabel,
    time: new Date().toLocaleString(),
    remark,
    ...(signToken ? { token: signToken } : {}),
  })
  const signUrl = `${baseUrl}/sign?${params.toString()}`
  qrSignUrl.value = signUrl
  try {
    qrDataUrl.value = await QRCode.toDataURL(signUrl, { width: 280, margin: 2 })
    await nextTick()
    qrDialogVisible.value = true
  } catch {
    ElMessage.warning('二维码生成失败，请手动发送签名链接')
    qrDialogVisible.value = true
  }
}

async function onLinkModeChange() {
  await regenerateQr()
}

async function doCheckOut() {
  submitting.value = true
  try {
    let ignoreConflict = false
    if (onePersonOneDeviceEnabled.value && checkOut.userName?.trim()) {
      const conflicts = await findUserAssetsConflicts(checkOut.userName)
      if (conflicts.length > 0) {
        const preview = conflicts
          .slice(0, 5)
          .map((a) => a.assetCode)
          .filter(Boolean)
          .join('、')
        try {
          await ElMessageBox.confirm(
            `检测到用户「${checkOut.userName.trim()}」已持有电脑（${preview || '已有资产'}）。是否继续出库？`,
            '一人一机冲突警告',
            { type: 'warning', confirmButtonText: '继续', cancelButtonText: '取消' },
          )
          ignoreConflict = true
        } catch {
          return
        }
      }
    }

    const reqId = uuid()
    const deptLabel = formatDepartmentDisplayLabel(
      checkOut.departmentId,
      departments.value,
      campuses.value,
    )
    const result = await apiRequest<any>('/api/operations/check-out', {
      method: 'POST',
      body: {
        requestId: reqId,
        assetId: checkOut.assetId,
        userName: checkOut.userName.trim(),
        departmentId: checkOut.departmentId,
        employeeId: checkOut.employeeId ?? undefined,
        ignoreConflict: ignoreConflict || undefined,
        remark: checkOut.remark || undefined,
      },
    })
    ElMessage.success('出库成功，请让领用人扫码签名确认')
    const asset = inStockAssets.value.find((a) => a.id === checkOut.assetId)
    const recordId = resolveRecordIdFromOpResult(result)
    await showSignQr(
      recordId,
      asset?.assetCode ?? '',
      checkOut.userName.trim(),
      deptLabel,
      checkOut.remark || '',
    )
    await loadAssets()
    checkOut.assetId = null
    checkOut.employeeId = null
    checkOut.userName = ''
    checkOut.departmentId = null
    checkOut.remark = ''
  } catch (e: any) {
    if (e?.status === 409 && e?.code === 'ONE_PERSON_ONE_DEVICE_CONFLICT') {
      const conflicts = e?.details?.conflicts ?? []
      const preview = Array.isArray(conflicts)
        ? conflicts
            .slice(0, 5)
            .map((x: any) => x.assetCode)
            .filter(Boolean)
            .join('、')
        : ''
      try {
        await ElMessageBox.confirm(
          `检测到冲突（${preview || '该用户已持有电脑'}）。是否继续出库？`,
          '一人一机冲突警告',
          { type: 'warning', confirmButtonText: '继续', cancelButtonText: '取消' },
        )
        const retryReqId = uuid()
        const deptLabelRetry = formatDepartmentDisplayLabel(
          checkOut.departmentId,
          departments.value,
          campuses.value,
        )
        const retryResult = await apiRequest<any>('/api/operations/check-out', {
          method: 'POST',
          body: {
            requestId: retryReqId,
            assetId: checkOut.assetId,
            userName: checkOut.userName.trim(),
            departmentId: checkOut.departmentId,
            employeeId: checkOut.employeeId ?? undefined,
            ignoreConflict: true,
            remark: checkOut.remark || undefined,
          },
        })
        ElMessage.success('出库成功，请让领用人扫码签名确认')
        const assetRetry = inStockAssets.value.find((a) => a.id === checkOut.assetId)
        await showSignQr(
          resolveRecordIdFromOpResult(retryResult),
          assetRetry?.assetCode ?? '',
          checkOut.userName.trim(),
          deptLabelRetry,
          checkOut.remark || '',
        )
        await loadAssets()
        checkOut.assetId = null
        checkOut.employeeId = null
        checkOut.userName = ''
        checkOut.departmentId = null
        checkOut.remark = ''
      } catch {
        // 用户取消
      }
      return
    }
    ElMessage.error(e?.message ?? '出库失败')
  } finally {
    submitting.value = false
  }
}

async function doAssign() {
  submitting.value = true
  try {
    await apiRequest('/api/operations/assign', {
      method: 'POST',
      body: {
        requestId: uuid(),
        assetId: assign.assetId,
        userName: String(assign.userName ?? '').trim(),
        departmentId: assign.departmentId,
        employeeId: assign.employeeId ?? undefined,
        remark: assign.remark || undefined,
      },
    })
    ElMessage.success('分配成功')
    await loadAssets()
    assign.assetId = null
    assign.employeeId = null
    assign.userName = ''
    assign.departmentId = null
    assign.remark = ''
  } catch (e: any) {
    ElMessage.error(e?.message ?? '分配失败')
  } finally {
    submitting.value = false
  }
}

async function doLend() {
  submitting.value = true
  try {
    let ignoreConflict = false
    if (onePersonOneDeviceEnabled.value && lend.userName?.trim()) {
      const conflicts = await findUserAssetsConflicts(lend.userName)
      if (conflicts.length > 0) {
        const preview = conflicts
          .slice(0, 5)
          .map((a) => a.assetCode)
          .filter(Boolean)
          .join('、')
        try {
          await ElMessageBox.confirm(
            `检测到用户「${lend.userName.trim()}」已持有电脑（${preview || '已有资产'}）。是否继续借出？`,
            '一人一机冲突警告',
            { type: 'warning', confirmButtonText: '继续', cancelButtonText: '取消' },
          )
          ignoreConflict = true
        } catch {
          return
        }
      }
    }

    const lendReqId = uuid()
    const lendDeptLabel = formatDepartmentDisplayLabel(
      lend.departmentId,
      departments.value,
      campuses.value,
    )
    const lendResult = await apiRequest<any>('/api/operations/lend', {
      method: 'POST',
      body: {
        requestId: lendReqId,
        assetId: lend.assetId,
        userName: lend.userName.trim(),
        departmentId: lend.departmentId,
        employeeId: lend.employeeId ?? undefined,
        ignoreConflict: ignoreConflict || undefined,
        expectedReturnDate: lend.expectedReturnDate
          ? new Date(`${lend.expectedReturnDate}T00:00:00`).toISOString()
          : undefined,
        remark: lend.remark || undefined,
      },
    })
    ElMessage.success('借出成功，请让借用人扫码签名确认')
    const lendAsset = inStockAssets.value.find((a) => a.id === lend.assetId)
    await showSignQr(
      resolveRecordIdFromOpResult(lendResult),
      lendAsset?.assetCode ?? '',
      lend.userName.trim(),
      lendDeptLabel,
      lend.remark || '',
    )
    await loadAssets()
    lend.assetId = null
    lend.employeeId = null
    lend.userName = ''
    lend.departmentId = null
    lend.expectedReturnDate = null
    lend.remark = ''
  } catch (e: any) {
    if (e?.status === 409 && e?.code === 'ONE_PERSON_ONE_DEVICE_CONFLICT') {
      const conflicts = e?.details?.conflicts ?? []
      const preview = Array.isArray(conflicts)
        ? conflicts
            .slice(0, 5)
            .map((x: any) => x.assetCode)
            .filter(Boolean)
            .join('、')
        : ''
      try {
        await ElMessageBox.confirm(
          `检测到冲突（${preview || '该用户已持有电脑'}）。是否继续借出？`,
          '一人一机冲突警告',
          { type: 'warning', confirmButtonText: '继续', cancelButtonText: '取消' },
        )
        const lendRetryReqId = uuid()
        const lendDeptLabelRetry = formatDepartmentDisplayLabel(
          lend.departmentId,
          departments.value,
          campuses.value,
        )
        const lendRetryResult = await apiRequest<any>('/api/operations/lend', {
          method: 'POST',
          body: {
            requestId: lendRetryReqId,
            assetId: lend.assetId,
            userName: lend.userName.trim(),
            departmentId: lend.departmentId,
            employeeId: lend.employeeId ?? undefined,
            ignoreConflict: true,
            expectedReturnDate: lend.expectedReturnDate
              ? new Date(`${lend.expectedReturnDate}T00:00:00`).toISOString()
              : undefined,
            remark: lend.remark || undefined,
          },
        })
        ElMessage.success('借出成功，请让借用人扫码签名确认')
        const lendAssetRetry = inStockAssets.value.find((a) => a.id === lend.assetId)
        await showSignQr(
          resolveRecordIdFromOpResult(lendRetryResult),
          lendAssetRetry?.assetCode ?? '',
          lend.userName.trim(),
          lendDeptLabelRetry,
          lend.remark || '',
        )
        await loadAssets()
        lend.assetId = null
        lend.employeeId = null
        lend.userName = ''
        lend.departmentId = null
        lend.expectedReturnDate = null
        lend.remark = ''
      } catch {
        // 用户取消
      }
      return
    }
    ElMessage.error(e?.message ?? '借出失败')
  } finally {
    submitting.value = false
  }
}

async function doPickUp() {
  submitting.value = true
  try {
    const selectedAsset = waitingPickupAssets.value.find((asset) => asset.id === pickup.assetId)
    const result = await apiRequest<any>('/api/operations/pick-up', {
      method: 'POST',
      body: { requestId: uuid(), assetId: pickup.assetId, remark: pickup.remark || undefined },
    })
    ElMessage.success('已确认领用，请让领用人扫码签名')
    await showSignQr(
      resolveRecordIdFromOpResult(result),
      selectedAsset?.assetCode ?? '',
      selectedAsset?.currentUserName ?? '',
      selectedAsset?.department?.displayPath ?? selectedAsset?.department?.name ?? '',
      pickup.remark || '',
    )
    await loadAssets()
    pickup.assetId = null
    pickup.remark = ''
  } catch (e: any) {
    ElMessage.error(e?.message ?? '确认领用失败')
  } finally {
    submitting.value = false
  }
}

async function doCancelAssign() {
  submitting.value = true
  try {
    await apiRequest('/api/operations/cancel-assign', {
      method: 'POST',
      body: { requestId: uuid(), assetId: pickup.assetId, remark: pickup.remark || undefined },
    })
    ElMessage.success('已取消分配')
    await loadAssets()
    pickup.assetId = null
    pickup.remark = ''
  } catch (e: any) {
    ElMessage.error(e?.message ?? '取消分配失败')
  } finally {
    submitting.value = false
  }
}

onMounted(async () => {
  await loadConfig()
  await ensureDefaultLendDate()
  await loadDepartments()
  await loadAssets()
  // 加载外网地址配置
  await loadExternalBaseUrl()
  hasExternalUrl.value = !!getCachedExternalBaseUrl()
})
</script>

<style scoped>
.page-wrap {
  padding: 24px;
  display: grid;
  gap: 20px;
  max-width: 960px;
  animation: ca-fade-in 0.4s ease-out;
}

.intro-card {
  border-radius: var(--ca-radius);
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
}

.main-card {
  border-radius: var(--ca-radius);
}

.policy-alert {
  margin-bottom: 16px;
}

.stock-tabs :deep(.el-tabs__header) {
  margin-bottom: 0;
}

.stock-tabs :deep(.el-tabs__nav-wrap::after) {
  height: 1px;
  background-color: var(--el-border-color-light);
}

.stock-tabs :deep(.el-tabs__item) {
  font-weight: 600;
}

.tab-panel {
  padding: 20px 4px 8px;
  max-width: 560px;
}

.tab-desc {
  margin: 0 0 18px;
  font-size: 13px;
  color: var(--ca-text-secondary);
  line-height: 1.6;
  padding: 10px 14px;
  border-radius: var(--ca-radius-sm);
  background: #f8fafc;
  border: 1px solid var(--ca-border-light);
}

.op-form :deep(.el-form-item) {
  margin-bottom: 18px;
}

.field-full {
  width: 100%;
  max-width: 420px;
}

.field-wide {
  width: 100%;
  max-width: 480px;
}

.field-date {
  width: 100%;
  max-width: 260px;
}

.btn-group {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.qr-dialog-body {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}

.qr-mode-toggle {
  margin-bottom: 16px;
}

.qr-hint {
  font-size: 14px;
  color: var(--ca-text-secondary);
  margin: 0 0 16px;
}

.qr-image {
  width: 280px;
  height: 280px;
  border-radius: var(--ca-radius-sm);
  border: 1px solid var(--ca-border-light);
}

.qr-link {
  width: 100%;
  margin-top: 16px;
}
</style>
