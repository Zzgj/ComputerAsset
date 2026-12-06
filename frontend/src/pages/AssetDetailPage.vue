<template>
  <div class="detail-page ca-animate">
    <div class="detail-top-bar">
      <el-button type="primary" @click="backToAssetList">返回资产列表</el-button>
      <div class="detail-top-actions">
        <div class="detail-id-hint">资产ID：{{ assetId }}</div>
        <el-button
          v-if="canDeleteAsset && asset"
          type="danger"
          plain
          size="small"
          @click="deleteAsset"
        >
          删除资产
        </el-button>
      </div>
    </div>
    <el-card shadow="never" v-if="asset">
      <div
        style="
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 16px;
          flex-wrap: wrap;
        "
      >
        <div>
          <div style="font-size: 22px; font-weight: 800">{{ asset.assetCode }}</div>
          <div style="color: #666; margin-top: 6px">
            序列号：{{ formatSerial(asset.serialNumber) }}
          </div>
          <div style="margin-top: 10px">
            <el-tag type="info" style="margin-right: 8px">{{ statusLabel(asset.status) }}</el-tag>
            <el-tag
              v-if="asset.department?.campus?.name"
              type="success"
              effect="plain"
              style="margin-right: 8px"
            >
              {{ asset.department.campus.name }}
            </el-tag>
            <el-tag
              v-if="asset.department?.deptPathOnly || asset.department?.name"
              effect="plain"
              style="margin-right: 8px"
            >
              {{ asset.department.deptPathOnly || asset.department.name }}
            </el-tag>
            <el-tag>
              <router-link
                v-if="asset.currentEmployee?.id"
                :to="`/employees/${asset.currentEmployee.id}`"
                class="employee-link"
              >
                {{ asset.currentEmployee.name }}
                <span class="employee-no">（{{ asset.currentEmployee.employeeNo }}）</span>
              </router-link>
              <span v-else>{{ formatText(asset.currentUserName) }}</span>
            </el-tag>
          </div>
          <div
            v-if="asset.status === 'pending_confirmation' && pendingSignUrl"
            class="pending-sign-hint"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
              <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
            </svg>
            <span>待签字确认</span>
            <el-radio-group
              v-if="canShowExternalToggle"
              v-model="pendingLinkMode"
              size="small"
              class="pending-link-mode"
            >
              <el-radio-button value="internal">内网</el-radio-button>
              <el-radio-button value="external">外网</el-radio-button>
            </el-radio-group>
            <el-button type="primary" size="small" text @click="copySignUrl"
              >复制签名链接</el-button
            >
          </div>
          <div
            v-if="asset.status === 'borrowed' && latestExpectedReturn"
            class="borrow-return-hint"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
            预计归还：{{ latestExpectedReturn }}
          </div>
          <div
            v-if="asset.department?.displayPath"
            style="margin-top: 8px; font-size: 13px; color: #606266"
          >
            全路径：{{ asset.department.displayPath }}
          </div>
        </div>
        <div style="min-width: 280px">
          <div
            style="display: flex; justify-content: flex-end; margin-bottom: 8px"
            v-if="canEditAsset"
          >
            <el-button type="warning" plain @click="openEditCore">编辑关键信息</el-button>
          </div>
          <el-descriptions :column="1" size="small" border>
            <el-descriptions-item label="设备模板">
              <el-tag v-if="asset.template?.name" type="primary" effect="plain">{{
                asset.template.name
              }}</el-tag>
              <el-tag v-else type="info" effect="plain">自定义</el-tag>
            </el-descriptions-item>
            <el-descriptions-item label="品牌">{{ formatText(asset.brand) }}</el-descriptions-item>
            <el-descriptions-item label="型号">{{ formatText(asset.model) }}</el-descriptions-item>
            <el-descriptions-item label="操作系统">{{ formatText(asset.os) }}</el-descriptions-item>
            <el-descriptions-item label="CPU">{{ formatText(asset.cpu) }}</el-descriptions-item>
            <el-descriptions-item label="内存">{{ formatText(asset.memory) }}</el-descriptions-item>
            <el-descriptions-item label="存储">{{
              formatText(asset.storage)
            }}</el-descriptions-item>
            <el-descriptions-item label="园区">{{
              formatText(asset.department?.campus?.name)
            }}</el-descriptions-item>
            <el-descriptions-item label="部门">{{
              formatText(asset.department?.deptPathOnly ?? asset.department?.name)
            }}</el-descriptions-item>
            <el-descriptions-item label="采购日期">{{
              toDate(asset.purchaseDate)
            }}</el-descriptions-item>
            <el-descriptions-item label="保修到期">{{
              asset.warrantyExpiry ? toDate(asset.warrantyExpiry) : '暂无'
            }}</el-descriptions-item>
            <el-descriptions-item label="所属批次">
              <el-tag v-if="asset.batch?.batchNo" type="info" effect="plain" size="small">{{
                asset.batch.batchNo + (asset.batch.name ? ' · ' + asset.batch.name : '')
              }}</el-tag>
              <span v-else style="color: var(--ca-text-muted)">无</span>
            </el-descriptions-item>
          </el-descriptions>
          <div
            style="
              margin-top: 10px;
              padding: 10px 12px;
              border: 1px dashed #e6a23c;
              background: #fff9ec;
              border-radius: 8px;
            "
          >
            <div style="font-size: 12px; color: #a1731a; font-weight: 700; margin-bottom: 6px">
              资产备注
            </div>
            <div style="color: #4e5969; line-height: 1.6; white-space: pre-wrap">
              {{ formatText(asset.remark) }}
            </div>
          </div>
        </div>
      </div>
    </el-card>

    <!-- 管理操作：需「出入库与流转操作」权限 -->
    <el-card shadow="never" style="margin-top: 16px" v-if="asset && canOperations">
      <div
        style="
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
        "
      >
        <div style="font-weight: 800">资产管理操作</div>
        <div style="color: #666; font-size: 13px">
          当前状态：<span style="font-weight: 700">{{ statusLabel(asset.status) }}</span>
        </div>
      </div>

      <div class="action-grid">
        <el-card shadow="never" style="border: 1px solid #eee" body-style="padding: 14px">
          <div style="font-weight: 700; margin-bottom: 8px">出库 / 借用</div>
          <div style="color: #666; font-size: 13px; margin-bottom: 10px">
            在库电脑：选择「出库（直接领用）」或「借出」，提交后扫码签字确认
          </div>
          <el-button
            type="primary"
            :disabled="asset.status !== 'in_stock'"
            @click="openStockOut"
          >
            出库 / 借用
          </el-button>
        </el-card>

        <el-card shadow="never" style="border: 1px solid #eee" body-style="padding: 14px">
          <div style="font-weight: 700; margin-bottom: 8px">调拨</div>
          <div style="color: #666; font-size: 13px; margin-bottom: 10px">
            使用中可换人换部门调拨；在库可跨园区/部门移动库存归属
          </div>
          <el-button
            type="primary"
            :disabled="asset.status !== 'in_use' && asset.status !== 'in_stock'"
            @click="openTransfer"
          >
            调拨
          </el-button>
        </el-card>

        <el-card shadow="never" style="border: 1px solid #eee" body-style="padding: 14px">
          <div style="font-weight: 700; margin-bottom: 8px">维修</div>
          <div style="color: #666; font-size: 13px; margin-bottom: 10px">
            {{
              asset.status === 'in_repair'
                ? '维修中：登记维修结果与维修费用'
                : '非报废状态：填写故障描述与维修商'
            }}
          </div>
          <el-button
            type="primary"
            :disabled="asset.status === 'retired'"
            @click="openRepair"
          >
            {{ asset.status === 'in_repair' ? '维修完成' : '送修' }}
          </el-button>
        </el-card>

        <el-card shadow="never" style="border: 1px solid #eee" body-style="padding: 14px">
          <div style="font-weight: 700; margin-bottom: 8px">报废</div>
          <div style="color: #666; font-size: 13px; margin-bottom: 10px">
            任意状态（非已报废）：填写报废原因
          </div>
          <el-button type="danger" :disabled="asset.status === 'retired'" @click="openRetire"
            >报废</el-button
          >
        </el-card>
      </div>
    </el-card>

    <el-card shadow="never" style="margin-top: 16px" v-if="records.length">
      <div style="font-weight: 700; margin-bottom: 10px">曾用人</div>
      <el-tag v-for="u in uniqueUsers" :key="u" style="margin: 4px 6px 0 0">
        {{ u }}
      </el-tag>
    </el-card>

    <el-card shadow="never" style="margin-top: 16px">
      <div
        style="
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 6px;
        "
      >
        <div style="font-weight: 700">流转历史</div>
        <div>
          <el-button
            v-if="canDeleteAsset && manualRecordCount"
            type="danger"
            text
            size="small"
            @click="clearManualRecords"
          >
            清空补录历史
          </el-button>
          <el-button
            v-if="canManualRecord"
            type="primary"
            text
            size="small"
            @click="manualRecordVisible = true"
          >
            + 补录历史
          </el-button>
        </div>
      </div>
      <div style="color: #909399; font-size: 12px; margin-bottom: 10px">
        每条为当时业务记录的归属部门（含园区）；调拨等可能造成跨园区，以记录为准。
      </div>
      <el-timeline v-if="timelineItems.length">
        <el-timeline-item
          v-for="r in timelineItems"
          :key="r.key"
          :timestamp="new Date(r.time).toLocaleString()"
          :type="
            r.kind === 'record' && r.action === 'manual_note'
              ? 'warning'
              : r.kind === 'record' && r.action === 'return'
                ? 'success'
                : 'primary'
          "
          placement="top"
        >
          <div class="timeline-title">
            {{ r.title }}
            <el-tag
              v-if="r.kind === 'record' && r.action === 'manual_note'"
              type="warning"
              size="small"
              style="margin-left: 6px"
              >手动补录</el-tag
            >
          </div>
          <div class="timeline-body" v-if="r.kind === 'record'">
            <div class="timeline-meta">
              <el-tag effect="plain" size="small">
                {{ r.action === 'return' ? '原使用人' : '用户' }}：{{ formatText(r.userName) }}
              </el-tag>
              <el-tag type="info" effect="plain" size="small">
                园区 / 部门：{{ formatText(r.departmentDisplay) }}
              </el-tag>
              <el-tag v-if="r.recordOperatorName" type="warning" effect="plain" size="small">
                操作人：{{ r.recordOperatorName }}
              </el-tag>
              <el-tag v-if="r.expectedReturnDate" type="danger" effect="plain" size="small">
                预计归还：{{ r.expectedReturnDate }}
              </el-tag>
            </div>
            <div v-if="r.faultDescription" class="timeline-remark">
              <span class="timeline-label">故障描述</span>
              <span class="timeline-value">{{ r.faultDescription }}</span>
            </div>
            <div class="timeline-remark">
              <span class="timeline-label">备注</span>
              <span class="timeline-value">{{ formatText(r.remark) }}</span>
            </div>
            <div v-if="r.proofImage" class="timeline-signature">
              <span class="timeline-label">{{
                r.action === 'signature_reset' ? '原领用签名（已作废）' : '领用签名'
              }}</span>
              <img :src="r.proofImage" alt="手写签名" class="signature-img" />
              <el-button
                v-if="
                  canOperations &&
                  (r.action === 'check_out' ||
                    r.action === 'pick_up' ||
                    r.action === 'lend' ||
                    r.action === 'transfer')
                "
                type="warning"
                size="small"
                text
                @click="openResetSignature(r)"
              >
                重新签收
              </el-button>
            </div>
            <div
              v-if="
                (r.action === 'check_out' || r.action === 'pick_up' || r.action === 'lend') &&
                !r.proofImage
              "
              class="timeline-unsigned"
            >
              <el-tag type="warning" effect="light" size="small">未签名确认</el-tag>
            </div>
            <div v-if="r.action === 'transfer' && canTransferUndo && canUndoTransfer(r.id)" class="timeline-undo">
              <el-button
                type="danger"
                size="small"
                plain
                :loading="submittingTransferUndo"
                @click="submitTransferUndo(r.id)"
              >
                撤销调拨
              </el-button>
            </div>
          </div>
          <div class="timeline-body" v-else>
            <div class="timeline-meta">
              <el-tag type="warning" effect="plain" size="small"
                >操作人：{{ r.operatorName }}</el-tag
              >
            </div>
            <div class="timeline-remark">
              <span class="timeline-label">变更</span>
              <span class="timeline-value">{{ r.changeSummary }}</span>
            </div>
          </div>
        </el-timeline-item>
      </el-timeline>
      <div v-else style="color: #666">暂无记录</div>
    </el-card>

    <el-dialog
      v-model="manualRecordVisible"
      title="补录流转历史"
      width="480px"
      :close-on-click-modal="false"
    >
      <el-form label-width="90px">
        <el-form-item label="使用人" required>
          <EmployeePicker
            v-model:employee-id="manualRecordForm.employeeId"
            v-model:user-name="manualRecordForm.userName"
            :campus-id="manualRecordCampusId"
            :departments="departments"
            :campuses="campuses"
            :allow-create="true"
            placeholder="搜索员工，或输入历史使用人"
          />
        </el-form-item>
        <el-form-item label="所属部门" required>
          <DepartmentCascader
            v-model="manualRecordForm.departmentId"
            :departments="departments"
            :campuses="campuses"
          />
        </el-form-item>
        <el-form-item label="使用日期" required>
          <el-date-picker
            v-model="manualRecordForm.actionDate"
            type="date"
            placeholder="选择日期"
            style="width: 100%"
            :disabled-date="(d: Date) => d.getTime() > Date.now()"
          />
        </el-form-item>
        <el-form-item label="备注">
          <el-input
            v-model="manualRecordForm.remark"
            type="textarea"
            :rows="2"
            placeholder="补录原因说明（可选）"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="manualRecordVisible = false">取消</el-button>
        <el-button type="primary" :loading="manualRecordSubmitting" @click="submitManualRecord"
          >确认补录</el-button
        >
      </template>
    </el-dialog>

    <!-- 重置签字确认 -->
    <el-dialog
      v-model="resetSignatureVisible"
      title="重新签收"
      width="460px"
      :close-on-click-modal="false"
    >
      <el-alert
        type="warning"
        :closable="false"
        show-icon
        title="此操作将作废原签名，资产状态回到「待签字确认」，接收人需重新签字。"
        style="margin-bottom: 12px"
      />
      <el-form label-width="80px">
        <el-form-item label="备注">
          <el-input
            v-model="resetSignatureRemark"
            type="textarea"
            :rows="2"
            placeholder="重置原因（可选）"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="resetSignatureVisible = false">取消</el-button>
        <el-button type="warning" :loading="resetSignatureSubmitting" @click="submitResetSignature"
          >确认重置</el-button
        >
      </template>
    </el-dialog>

    <el-card shadow="never" style="margin-top: 16px" v-if="repairs.length">
      <div style="font-weight: 700; margin-bottom: 10px">维修记录</div>
      <el-table :data="repairs" size="small" style="width: 100%">
        <el-table-column prop="faultDescription" label="故障描述" />
        <el-table-column prop="repairVendor" label="维修商" />
        <el-table-column prop="repairCost" label="维修费用" />
        <el-table-column label="结果">
          <template #default="{ row }">
            <el-tag v-if="isRepairPending(row)" type="warning" effect="light" size="small">
              待维修
            </el-tag>
            <el-tag v-else :type="row.repairResult === 'fixed' ? 'success' : 'danger'" effect="light" size="small">
              {{ row.repairResult === 'fixed' ? '已修复' : '无法修复' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="remark" label="备注" show-overflow-tooltip />
        <el-table-column label="开始/结束">
          <template #default="{ row }">
            <span v-if="isRepairPending(row)">
              {{ toDate(row.startDate) }}
              <span style="color: #e6a23c; margin-left: 6px">维修中</span>
            </span>
            <span v-else>{{ toDate(row.startDate) }} - {{ toDate(row.endDate) }}</span>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <!-- 出库 / 借用（二选一） -->
    <el-dialog
      v-model="stockOutDialogVisible"
      title="出库 / 借用"
      width="680px"
      :close-on-click-modal="false"
    >
      <el-alert
        type="info"
        :closable="false"
        show-icon
        title="出库为正式领用；借用需填写预计归还日期。提交后均需扫码签字确认。"
        style="margin-bottom: 12px"
      />
      <el-form :model="stockOutForm" label-width="110px">
        <el-form-item label="办理类型" required>
          <el-radio-group v-model="stockOutForm.mode">
            <el-radio-button value="check_out">出库（直接领用）</el-radio-button>
            <el-radio-button value="assign">分配（待领用）</el-radio-button>
            <el-radio-button value="lend">借用</el-radio-button>
          </el-radio-group>
          <div class="mode-hint">{{ stockOutModeHint }}</div>
        </el-form-item>
        <el-form-item label="使用人" required>
          <EmployeePicker
            v-model:employee-id="stockOutForm.employeeId"
            v-model:user-name="stockOutForm.userName"
            :campus-id="stockOutCampusId"
            :departments="departments"
            :campuses="campuses"
            placeholder="搜索使用人姓名或工号"
            @select="onStockOutEmployeeSelect"
          />
          <div v-if="stockOutEmployeeInfo" class="picker-info">
            所属：{{ stockOutEmployeeInfo }}
          </div>
        </el-form-item>
        <el-form-item label="部门" required>
          <DepartmentCascader
            v-model="stockOutForm.departmentId"
            :departments="stockOutDeptOptions"
            :campuses="stockOutCampusOptions"
          />
          <div class="mode-hint">{{ stockOutDeptHint }}</div>
        </el-form-item>
        <el-form-item v-if="stockOutCampusConflict" label=" ">
          <el-alert type="warning" :closable="false" show-icon>
            <template #title>
              使用人「{{ stockOutForm.userName }}」属于
              <b>{{ stockOutEmployeeCampusName }}</b>，但所选部门属于
              <b>{{ stockOutDeptCampusName }}</b>，提交会被拒绝。请把「部门」改成
              {{ stockOutEmployeeCampusName }} 下的部门，或重新选择使用人。
            </template>
          </el-alert>
        </el-form-item>
        <el-form-item v-if="stockOutForm.mode === 'lend'" label="预计归还" required>
          <el-date-picker
            v-model="stockOutForm.expectedReturnDate"
            type="date"
            placeholder="选择日期"
            value-format="YYYY-MM-DD"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item label="备注">
          <el-input type="textarea" v-model="stockOutForm.remark" :rows="3" placeholder="可选" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="stockOutDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="submittingStockOut" @click="submitStockOut">
          {{
            stockOutForm.mode === 'lend'
              ? '提交借出'
              : stockOutForm.mode === 'assign'
                ? '提交分配'
                : '提交出库'
          }}
        </el-button>
      </template>
    </el-dialog>

    <!-- 调拨（使用中调拨 / 在库调拨 二选一） -->
    <el-dialog
      v-model="transferDialogVisible"
      :title="transferForm.mode === 'stock_transfer' ? '在库调拨' : '调拨'"
      width="620px"
      :close-on-click-modal="false"
    >
      <el-alert
        v-if="transferForm.mode === 'stock_transfer'"
        type="info"
        :closable="false"
        show-icon
        title="仅移动在库电脑的园区/部门归属，不产生领用签字。"
        style="margin-bottom: 12px"
      />
      <el-alert
        v-else
        type="error"
        :closable="false"
        show-icon
        title="请勿私下交接资产，必须由 IT 部门介入完成调拨流程"
        style="margin-bottom: 12px"
      />
      <el-form :model="transferForm" label-width="100px">
        <el-form-item label="调拨类型">
          <el-radio-group v-model="transferForm.mode" @change="onTransferModeChange">
            <el-radio-button value="transfer" :disabled="asset?.status !== 'in_use'">
              使用中调拨
            </el-radio-button>
            <el-radio-button value="stock_transfer" :disabled="asset?.status !== 'in_stock'">
              在库调拨
            </el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item v-if="transferForm.mode === 'transfer'" label="领用人">
          <EmployeePicker
            v-model:employee-id="transferForm.employeeId"
            v-model:user-name="transferForm.userName"
            :campus-id="null"
            :departments="departments"
            :campuses="campuses"
            placeholder="搜索新使用人姓名或工号（可跨园区）"
            @select="onTransferEmployeeSelect"
          />
          <div v-if="transferEmployeeInfo" class="picker-info">
            所属：{{ transferEmployeeInfo }}
          </div>
        </el-form-item>
        <el-form-item label="目标部门">
          <DepartmentCascader
            v-model="transferForm.departmentId"
            :departments="transferDeptOptions"
            :campuses="transferCampusOptions"
          />
        </el-form-item>
        <el-form-item v-if="transferCampusConflict" label=" ">
          <el-alert type="warning" :closable="false" show-icon>
            <template #title>
              领用人「{{ transferForm.userName }}」属于
              <b>{{ transferEmployeeCampusName }}</b>，但目标部门属于
              <b>{{ transferDeptCampusName }}</b>，提交会被拒绝。请把「目标部门」改成
              {{ transferEmployeeCampusName }} 下的部门，或重新选择领用人。
            </template>
          </el-alert>
        </el-form-item>
        <el-form-item label="备注">
          <el-input type="textarea" v-model="transferForm.remark" :rows="4" placeholder="可选" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="transferDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="submittingTransfer" @click="submitTransfer">
          {{ transferForm.mode === 'stock_transfer' ? '提交在库调拨' : '提交调拨' }}
        </el-button>
      </template>
    </el-dialog>

    <!-- 维修（送修 / 维修完成 合并，按资产状态切换） -->
    <el-dialog
      v-model="repairDialogVisible"
      :title="asset?.status === 'in_repair' ? '维修完成' : '送修'"
      width="680px"
      :close-on-click-modal="false"
    >
      <el-form v-if="asset?.status !== 'in_repair'" :model="repairForm" label-width="110px">
        <el-form-item label="故障描述" required>
          <el-input
            type="textarea"
            v-model="repairForm.faultDescription"
            :rows="4"
            placeholder="填写故障现象"
          />
        </el-form-item>
        <el-form-item label="维修商" required>
          <el-input v-model="repairForm.repairVendor" placeholder="维修商/维修人名称" />
        </el-form-item>
        <el-form-item label="备注">
          <el-input type="textarea" v-model="repairForm.remark" :rows="3" placeholder="可选" />
        </el-form-item>
      </el-form>
      <el-form v-else :model="repairDoneForm" label-width="110px">
        <el-form-item label="维修结果" required>
          <el-radio-group v-model="repairDoneForm.repairResult">
            <el-radio-button value="fixed">已修复</el-radio-button>
            <el-radio-button value="unfixable">无法修复</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="维修费用" required>
          <el-input-number
            v-model="repairDoneForm.repairCost"
            :min="0"
            :step="0.01"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item label="备注">
          <el-input type="textarea" v-model="repairDoneForm.remark" :rows="3" placeholder="可选" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="repairDialogVisible = false">取消</el-button>
        <el-button
          v-if="asset?.status !== 'in_repair'"
          type="primary"
          :loading="submittingRepair"
          @click="submitRepair"
        >
          提交送修
        </el-button>
        <el-button
          v-else
          type="primary"
          :loading="submittingRepairDone"
          @click="submitRepairDone"
        >
          提交维修完成
        </el-button>
      </template>
    </el-dialog>


    <!-- 报废 -->
    <el-dialog
      v-model="retireDialogVisible"
      title="报废"
      width="600px"
      :close-on-click-modal="false"
    >
      <el-form :model="retireForm" label-width="100px">
        <el-form-item label="报废原因">
          <el-input
            type="textarea"
            v-model="retireForm.remark"
            :rows="4"
            placeholder="填写报废原因/说明"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="retireDialogVisible = false">取消</el-button>
        <el-button type="danger" :loading="submittingRetire" @click="submitRetire"
          >确认报废</el-button
        >
      </template>
    </el-dialog>

    <!-- 关键信息编辑：需「登记/编辑资产」权限 -->
    <el-dialog
      v-model="editCoreDialogVisible"
      title="编辑资产关键信息（高风险）"
      width="720px"
      :close-on-click-modal="false"
    >
      <el-alert
        type="warning"
        :closable="false"
        show-icon
        title="此操作会影响资产标识与追溯，请确认变更依据（如重装、贴标调整）后再提交。"
        style="margin-bottom: 12px"
      />
      <el-form :model="editCoreForm" label-width="100px">
        <el-form-item label="电脑编号" required>
          <el-input v-model="editCoreForm.assetCode" />
        </el-form-item>
        <el-form-item label="序列号" required>
          <el-input v-model="editCoreForm.serialNumber" />
        </el-form-item>
        <el-form-item label="品牌">
          <el-input v-model="editCoreForm.brand" />
        </el-form-item>
        <el-form-item label="型号">
          <el-input v-model="editCoreForm.model" />
        </el-form-item>
        <el-form-item label="操作系统">
          <el-input v-model="editCoreForm.os" />
        </el-form-item>
        <el-form-item label="CPU">
          <el-input v-model="editCoreForm.cpu" />
        </el-form-item>
        <el-form-item label="内存">
          <el-input v-model="editCoreForm.memory" />
        </el-form-item>
        <el-form-item label="存储">
          <el-input v-model="editCoreForm.storage" />
        </el-form-item>
        <el-form-item label="备注">
          <el-input type="textarea" v-model="editCoreForm.remark" :rows="3" />
        </el-form-item>
        <el-form-item label="所属批次">
          <el-select v-model="editCoreForm.batchId" placeholder="无批次" clearable filterable>
            <el-option v-for="b in batches" :key="b.id" :label="b.batchNo + (b.name ? ' · ' + b.name : '')" :value="b.id" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="editCoreDialogVisible = false">取消</el-button>
        <el-button type="danger" :loading="submittingEditCore" @click="submitEditCore"
          >确认修改</el-button
        >
      </template>
    </el-dialog>

    <el-dialog v-model="signQrDialogVisible" :title="signQrTitle" width="400px" align-center>
      <div class="qr-dialog-body">
        <p class="qr-hint">{{ signQrHint }}</p>
        <div v-if="hasExternalUrl" class="qr-mode-toggle">
          <el-radio-group v-model="signQrLinkMode" @change="onSignLinkModeChange" size="small">
            <el-radio-button value="internal">内网</el-radio-button>
            <el-radio-button value="external">外网</el-radio-button>
          </el-radio-group>
        </div>
        <img v-if="signQrDataUrl" :src="signQrDataUrl" alt="签名二维码" class="qr-image" />
        <div class="qr-link">
          <el-input :model-value="signQrSignUrl" readonly size="small">
            <template #append>
              <el-button @click="copySignQrLink">复制链接</el-button>
            </template>
          </el-input>
        </div>
      </div>
      <template #footer>
        <el-button @click="signQrDialogVisible = false">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import QRCode from 'qrcode'
import { useRoute, useRouter } from 'vue-router'
import { apiRequest } from '../services/api'
import { actionLabel } from '../actionLabel'
import { useAuthStore } from '../stores/auth'
import { ElMessage, ElMessageBox } from 'element-plus'
import DepartmentCascader from '../components/DepartmentCascader.vue'
import EmployeePicker from '../components/EmployeePicker.vue'
import { getBaseUrlForMode, loadExternalBaseUrl, getCachedExternalBaseUrl } from '../lib/publicBaseUrl'
import { copyTextToClipboardWithToast } from '../lib/clipboard'
import { formatDepartmentDisplayLabel } from '../lib/departmentDisplay'

const route = useRoute()
const router = useRouter()
const assetId = Number(route.params.id)
const detailLoading = ref(true)

function backToAssetList() {
  router.push({ name: 'assets', query: route.query })
}

const asset = ref<any | null>(null)
const records = ref<any[]>([])
const repairs = ref<any[]>([])
const campuses = ref<Array<{ id: number; name: string; sortOrder: number }>>([])
const batches = ref<Array<{ id: number; batchNo: string; name?: string }>>([])
const departments = ref<
  Array<{
    id: number
    name: string
    displayPath?: string
    campusId: number
    parentId: number | null
    sortOrder: number
  }>
>([])

const authStore = useAuthStore()
const canOperations = computed(() => authStore.can('operations.execute'))
const canEditAsset = computed(() => authStore.can('assets.write'))
const canManualRecord = computed(() => canEditAsset.value && canOperations.value)
const canDeleteAsset = computed(() => authStore.can('assets.delete'))
const canTransferUndo = computed(() => authStore.can('operations.transfer_undo'))
const manualRecordCount = computed(
  () => records.value.filter((record) => record.action === 'manual_note').length,
)
const changeLogs = ref<any[]>([])

const signQrDialogVisible = ref(false)
const signQrDataUrl = ref('')
const signQrSignUrl = ref('')
const signQrLinkMode = ref<'internal' | 'external'>('internal')
const hasExternalUrl = ref(false)

/** 签字二维码类型：调拨 / 出库 / 借用，决定弹窗文案与签字页展示 */
type SignQrKind = 'transfer' | 'check_out' | 'lend'

// 存储签字二维码生成参数，切换内外网时重新生成
const signQrParams = ref<{
  recordId: number
  userName: string
  departmentId: number | null
  remark: string
  kind: SignQrKind
} | null>(null)

const signQrTitle = computed(() =>
  signQrParams.value?.kind === 'transfer' ? '调拨签字确认' : '领用/借用签字确认',
)
const signQrHint = computed(() =>
  signQrParams.value?.kind === 'transfer'
    ? '请让接收人使用手机扫描二维码，核对调拨信息后手写签名确认'
    : '请让使用人使用手机扫描二维码，核对信息后手写签名确认',
)

function toDate(d: any) {
  if (!d) return '暂无'
  return new Date(d).toLocaleDateString()
}

function formatText(v: unknown) {
  const s = String(v ?? '').trim()
  if (!s) return '暂无'
  return s
}

function formatSerial(serialNumber: string) {
  const s = String(serialNumber ?? '').trim()
  if (!s) return '暂无'
  if (s === '暂无' || s.startsWith('暂无-')) return '暂无'
  return s
}

function statusLabel(statusRaw: string) {
  const s = String(statusRaw ?? '').trim()
  const map: Record<string, string> = {
    in_stock: '在库',
    waiting_pickup: '待领用',
    pending_confirmation: '待签字确认',
    in_use: '使用中',
    borrowed: '借用中',
    in_repair: '维修中',
    retired: '已报废',
  }
  return map[s] ?? s
}

const uniqueUsers = computed(() => {
  const set = new Set<string>()
  for (const r of records.value) {
    if (typeof r.userName === 'string' && r.userName.trim()) set.add(r.userName)
  }
  return Array.from(set)
})

const pendingLinkMode = ref<'internal' | 'external'>('internal')

const pendingSignParams = computed(() => {
  if (asset.value?.status !== 'pending_confirmation') return null
  const latestUnsigned = [...records.value]
    .filter(
      (r) =>
        (r.action === 'check_out' ||
          r.action === 'pick_up' ||
          r.action === 'lend' ||
          r.action === 'transfer') &&
        !r.proofImage,
    )
    .sort((a, b) => new Date(b.actionDate).getTime() - new Date(a.actionDate).getTime())[0]
  if (!latestUnsigned) return null
  const dept =
    latestUnsigned.department?.displayPath ??
    latestUnsigned.department?.deptPathOnly ??
    latestUnsigned.department?.name ??
    ''
  const params = new URLSearchParams({
    recordId: String(latestUnsigned.id),
    assetCode: asset.value?.assetCode ?? '',
    userName: latestUnsigned.userName ?? '',
    department: dept,
    time: new Date(latestUnsigned.actionDate).toLocaleString(),
    remark: latestUnsigned.remark ?? '',
  })
  if (latestUnsigned.action === 'transfer') params.set('kind', 'transfer')
  return params
})

/** 取签字防枚举 token（后端 HMAC 生成，避免 recordId 被匿名枚举） */
async function fetchSignToken(recordId: number): Promise<string> {
  try {
    const data = await apiRequest<{ token: string }>(`/api/operations/sign-token/${recordId}`)
    return data.token ?? ''
  } catch {
    return ''
  }
}

/**
 * 待签字链接（含 token）。
 * 必须带 token，否则在 SIGN_LINK_STRICT 严格模式下扫码会直接 403。
 * token 需要请求后端，因此用 ref + watch 异步维护，而不是同步 computed。
 */
const pendingSignUrl = ref('')

watch(
  [pendingSignParams, pendingLinkMode],
  async () => {
    const params = pendingSignParams.value
    if (!params) {
      pendingSignUrl.value = ''
      return
    }
    const recordId = Number(params.get('recordId'))
    const token = Number.isFinite(recordId) && recordId > 0 ? await fetchSignToken(recordId) : ''
    if (token) params.set('token', token)
    const baseUrl = getBaseUrlForMode(pendingLinkMode.value)
    pendingSignUrl.value = `${baseUrl}/sign?${params.toString()}`
  },
  { immediate: true },
)

const canShowExternalToggle = computed(() => hasExternalUrl.value && asset.value?.status === 'pending_confirmation' && !!pendingSignParams.value)

async function copySignUrl() {
  await copyTextToClipboardWithToast(pendingSignUrl.value, '签名链接已复制')
}

function resolveRecordIdFromOpResult(result: any): number | undefined {
  if (!result || typeof result !== 'object') return undefined
  const id = result.assetRecord?.id ?? result.assetRecordId
  return typeof id === 'number' && Number.isFinite(id) ? id : undefined
}

async function copySignQrLink() {
  await copyTextToClipboardWithToast(signQrSignUrl.value, '链接已复制')
}

async function showSignQr(
  recordId: number | undefined,
  userName: string,
  departmentId: number | null,
  remark: string,
  kind: SignQrKind = 'transfer',
) {
  if (!recordId) {
    ElMessage.warning('未获取到签名记录编号，请刷新后从上方复制签名链接')
    return
  }
  signQrParams.value = { recordId, userName, departmentId, remark, kind }
  signQrLinkMode.value = 'internal'
  await regenerateSignQr()
}

async function regenerateSignQr() {
  if (!signQrParams.value) return
  const { recordId, userName, departmentId, remark, kind } = signQrParams.value
  const deptLabel = formatDepartmentDisplayLabel(departmentId, departments.value, campuses.value)
  const baseUrl = getBaseUrlForMode(signQrLinkMode.value)
  const signToken = await fetchSignToken(recordId)
  const params = new URLSearchParams({
    recordId: String(recordId),
    assetCode: asset.value?.assetCode ?? '',
    userName,
    department: deptLabel,
    time: new Date().toLocaleString(),
    remark,
    ...(kind === 'transfer' ? { kind: 'transfer' } : {}),
    ...(signToken ? { token: signToken } : {}),
  })
  const signUrl = `${baseUrl}/sign?${params.toString()}`
  signQrSignUrl.value = signUrl
  try {
    signQrDataUrl.value = await QRCode.toDataURL(signUrl, { width: 280, margin: 2 })
    await nextTick()
    signQrDialogVisible.value = true
  } catch {
    ElMessage.warning('二维码生成失败，请使用复制链接')
    signQrDialogVisible.value = true
  }
}

async function onSignLinkModeChange() {
  await regenerateSignQr()
}

const latestExpectedReturn = computed(() => {
  const lendRecord = [...records.value]
    .filter((r) => r.action === 'lend' && r.expectedReturnDate)
    .sort((a, b) => new Date(b.actionDate).getTime() - new Date(a.actionDate).getTime())[0]
  if (!lendRecord?.expectedReturnDate) return ''
  return new Date(lendRecord.expectedReturnDate).toLocaleDateString()
})

/** 流转时间线：最新在前，便于看到刚发生的归还等操作 */
const sortedRecords = computed(() =>
  [...records.value].sort(
    (a, b) => new Date(b.actionDate).getTime() - new Date(a.actionDate).getTime(),
  ),
)
const timelineItems = computed(() => {
  const purchaseDate = asset.value?.purchaseDate
  const flow = sortedRecords.value
    .map((r: any) => ({
    key: `record-${r.id}`,
    id: r.id,
    kind: 'record' as const,
    // 入库记录的 actionDate 是提交时刻，但用户认知的"入库时间"是采购日期。
    // 用 purchaseDate 排序，让导入历史 + 补录记录能按真实发生顺序展示。
    time: r.action === 'stock_in' && purchaseDate ? purchaseDate : r.actionDate,
    title: actionLabel(r.action),
    action: String(r.action ?? ''),
    userName: r.userName,
    departmentDisplay: r.department?.displayPath ?? r.department?.name ?? '-',
    remark: r.remark ?? '-',
    recordOperatorName: r.operator?.realName?.trim() || r.operator?.username?.trim() || '',
    expectedReturnDate: r.expectedReturnDate
      ? new Date(r.expectedReturnDate).toLocaleDateString()
      : '',
    proofImage: r.proofImage ?? '',
    faultDescription: r.faultDescription ?? '',
  }))
  const edits = (changeLogs.value ?? []).map((l: any) => {
    const before = l?.detail?.before ?? {}
    const after = l?.detail?.after ?? {}
    const keys = [
      'assetCode',
      'serialNumber',
      'brand',
      'model',
      'os',
      'cpu',
      'memory',
      'storage',
      'remark',
    ] as const
    const labelMap: Record<(typeof keys)[number], string> = {
      assetCode: '电脑编号',
      serialNumber: '序列号',
      brand: '品牌',
      model: '型号',
      os: '操作系统',
      cpu: 'CPU',
      memory: '内存',
      storage: '存储',
      remark: '资产备注',
    }
    const changed = keys.filter((k) => String(before?.[k] ?? '') !== String(after?.[k] ?? ''))
    const fmt = (v: unknown) => {
      const s = String(v ?? '').trim()
      return s || '（空）'
    }
    const details = changed.map((k) => `${labelMap[k]}：${fmt(before?.[k])} -> ${fmt(after?.[k])}`)
    return {
      key: `log-${l.id}`,
      kind: 'log' as const,
      time: l.createdAt,
      title: '关键信息修改',
      operatorName: l.operator?.realName ?? l.operator?.username ?? '-',
      changeSummary: details.length ? details.join('；') : '字段更新',
    }
  })
  return [...flow, ...edits].sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime())
})

function uuid() {
  return (crypto as any).randomUUID ? (crypto as any).randomUUID() : String(Date.now())
}

async function loadDepartments() {
  const d = await apiRequest<{
    items: any[]
    campuses: Array<{ id: number; name: string; sortOrder: number }>
  }>('/api/departments/transfer-targets')
  departments.value = d.items ?? []
  campuses.value = d.campuses ?? []
  // 加载批次列表
  try {
    const bRes = await apiRequest<{ items: any[] }>('/api/batches')
    batches.value = bRes.items ?? []
  } catch { /* 静默 */ }
}

async function reload() {
  detailLoading.value = true
  try {
    const [a, r, rep, logs] = await Promise.all([
      apiRequest<any>(`/api/assets/${assetId}`),
      apiRequest<{ records: any[] }>(`/api/assets/${assetId}/records`),
      apiRequest<{ repairs: any[] }>(`/api/assets/${assetId}/repairs`),
      apiRequest<{ logs: any[] }>(`/api/assets/${assetId}/change-logs`),
    ])
    asset.value = a.asset ?? a
    records.value = r.records ?? []
    repairs.value = rep.repairs ?? []
    changeLogs.value = logs.logs ?? []
  } catch (e: any) {
    ElMessage.error(e?.message ?? '加载资产详情失败')
  } finally {
    detailLoading.value = false
  }
}

// ---- 对话框与表单状态 ----
const transferDialogVisible = ref(false)
const stockOutDialogVisible = ref(false)
const repairDialogVisible = ref(false)
const retireDialogVisible = ref(false)

const submittingTransfer = ref(false)
const submittingStockOut = ref(false)
const submittingRepair = ref(false)
const submittingRepairDone = ref(false)
const submittingRetire = ref(false)
const editCoreDialogVisible = ref(false)
const submittingEditCore = ref(false)
const submittingTransferUndo = ref(false)

/** 已撤销的调拨记录 ID 集合（前端内存标记，reload 后清空） */
const undoneTransferIds = ref<Set<number>>(new Set())

/** 判断某条 transfer 记录是否可撤销 */
function canUndoTransfer(recordId: number): boolean {
  if (undoneTransferIds.value.has(recordId)) return false
  const transferRecords = records.value
    .filter((r: any) => r.action === 'transfer')
    .sort((a: any, b: any) => new Date(b.actionDate).getTime() - new Date(a.actionDate).getTime())
  if (!transferRecords.length) return false
  return transferRecords[0].id === recordId
}

async function submitTransferUndo(recordId: number) {
  try {
    await ElMessageBox.confirm(
      '确认撤销此调拨操作？资产将恢复为调拨前的状态。',
      '撤销调拨',
      { type: 'warning', confirmButtonText: '确认撤销', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  submittingTransferUndo.value = true
  try {
    await apiRequest<any>('/api/operations/transfer-undo', {
      method: 'POST',
      body: {
        requestId: `undo-transfer-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        assetId,
      },
    })
    ElMessage.success('调拨已撤销')
    undoneTransferIds.value.add(recordId)
    await reload()
  } catch (e: any) {
    ElMessage.error(e?.message ?? '撤销调拨失败')
  } finally {
    submittingTransferUndo.value = false
  }
}

const transferForm = reactive<any>({
  /** transfer=使用中调拨（需扫码签字）；stock_transfer=在库调拨 */
  mode: 'transfer' as 'transfer' | 'stock_transfer',
  employeeId: null as number | null,
  userName: '',
  departmentId: null as number | null,
  remark: '',
})

const stockOutForm = reactive<any>({
  /** check_out=出库（直接领用）；assign=分配待领用；lend=借用 */
  mode: 'check_out' as 'check_out' | 'assign' | 'lend',
  employeeId: null as number | null,
  userName: '',
  departmentId: null as number | null,
  expectedReturnDate: '' as string,
  remark: '',
})

/** 出库/借用：所选使用人的园区与部门（用于展示与园区一致性预校验） */
const stockOutEmployee = ref<{ campusId: number | null; departmentId: number | null } | null>(null)
/** 调拨：所选领用人的园区与部门 */
const transferEmployee = ref<{ campusId: number | null; departmentId: number | null } | null>(null)

function campusName(campusId: number | null | undefined): string {
  if (campusId == null) return '—'
  return campuses.value.find((c: any) => c.id === campusId)?.name ?? `园区#${campusId}`
}

function deptCampusIdOf(departmentId: number | null | undefined): number | null {
  if (departmentId == null) return null
  return departments.value.find((d: any) => d.id === departmentId)?.campusId ?? null
}

/** 部门全路径，用于提示「使用人到底在哪个部门」 */
function deptDisplayPath(departmentId: number | null | undefined): string {
  if (departmentId == null) return ''
  return formatDepartmentDisplayLabel(departmentId, departments.value, campuses.value)
}

const stockOutEmployeeInfo = computed(() => {
  const e = stockOutEmployee.value
  if (!e) return ''
  const dept = e.departmentId ? deptDisplayPath(e.departmentId) : '未设置部门'
  return `${campusName(e.campusId)} / ${dept}`
})

const stockOutDeptCampusName = computed(() => campusName(deptCampusIdOf(stockOutForm.departmentId)))

const stockOutCampusConflict = computed(() => {
  const e = stockOutEmployee.value
  const deptCampus = deptCampusIdOf(stockOutForm.departmentId)
  if (!e || e.campusId == null || deptCampus == null) return false
  return e.campusId !== deptCampus
})

const stockOutEmployeeCampusName = computed(() => campusName(stockOutEmployee.value?.campusId))

const transferEmployeeInfo = computed(() => {
  const e = transferEmployee.value
  if (!e) return ''
  const dept = e.departmentId ? deptDisplayPath(e.departmentId) : '未设置部门'
  return `${campusName(e.campusId)} / ${dept}`
})

const transferDeptCampusName = computed(() => campusName(deptCampusIdOf(transferForm.departmentId)))

const transferCampusConflict = computed(() => {
  const e = transferEmployee.value
  const deptCampus = deptCampusIdOf(transferForm.departmentId)
  if (!e || e.campusId == null || deptCampus == null) return false
  return e.campusId !== deptCampus
})

const transferEmployeeCampusName = computed(() => campusName(transferEmployee.value?.campusId))

/**
 * 部门下拉按「使用人所属园区」收窄：从源头上避免选到其他园区的部门，
 * 也就不会再触发「员工所属园区与目标部门园区不一致」。
 * 未选使用人时仍显示全部园区（保持原有可用性）。
 */
function scopeDepts(campusId: number | null) {
  if (campusId == null) return departments.value
  return departments.value.filter((d: any) => d.campusId === campusId)
}

function scopeCampuses(campusId: number | null) {
  if (campusId == null) return campuses.value
  return campuses.value.filter((c: any) => c.id === campusId)
}

const stockOutDeptOptions = computed(() => scopeDepts(stockOutEmployee.value?.campusId ?? null))
const stockOutCampusOptions = computed(() => scopeCampuses(stockOutEmployee.value?.campusId ?? null))

const stockOutDeptHint = computed(() => {
  const cid = stockOutEmployee.value?.campusId ?? null
  if (cid != null) {
    return `已按使用人所属园区「${campusName(cid)}」过滤，只能选择该园区下的部门。`
  }
  return '可选择任意园区的使用人；选定使用人后，部门会自动过滤到其所属园区。'
})

const transferDeptOptions = computed(() => scopeDepts(transferEmployee.value?.campusId ?? null))
const transferCampusOptions = computed(() =>
  scopeCampuses(transferEmployee.value?.campusId ?? null),
)

const stockOutModeHint = computed(() => {
  if (stockOutForm.mode === 'assign')
    return '设备先进入「待领用」，需在出库/借用页确认领用并扫码签字后才变为使用中。'
  if (stockOutForm.mode === 'lend') return '临时借出，需填写预计归还日期，签字确认后转为借用中。'
  return '正式领用，签字确认后转为使用中。'
})

/**
 * 员工搜索的园区范围。
 * 注意：这里刻意不回落「资产所在园区」——后端校验的是「员工园区 == 所选部门园区」，
 * 与资产所在园区无关，跨园区领用是合法业务。若在此锁定资产园区，
 * 会把跨园区领用静默堵死（只能搜到资产所在园区的员工）。
 * 未选部门时不限园区；选了部门后限定为该部门园区，保证与后端校验一致。
 */
const stockOutCampusId = computed<number | null>(() => {
  const did = stockOutForm.departmentId
  if (!did) return null
  const dept = departments.value.find((d: any) => d.id === did)
  return dept?.campusId ?? null
})

const repairForm = reactive<any>({
  faultDescription: '',
  repairVendor: '',
  remark: '',
})

const repairDoneForm = reactive<any>({
  repairResult: 'fixed' as 'fixed' | 'unfixable',
  repairCost: 0,
  remark: '',
})

const retireForm = reactive<any>({
  remark: '',
})
const editCoreForm = reactive<any>({
  assetCode: '',
  serialNumber: '',
  brand: '',
  model: '',
  os: '',
  cpu: '',
  memory: '',
  storage: '',
  batchId: null as number | null,
  remark: '',
})

/**
 * 送修 / 归还转维修时创建的维修记录：endDate 与 startDate 相同（非空列约束），
 * 表示「维修尚未完成」。完成时会由 /repair-done 写入真实 endDate。
 */
function isRepairPending(row: any): boolean {
  if (!row?.startDate || !row?.endDate) return false
  const s = new Date(row.startDate).getTime()
  const e = new Date(row.endDate).getTime()
  if (Number.isNaN(s) || Number.isNaN(e)) return false
  return s === e
}

function defaultReturnDate(days = 7) {
  const d = new Date()
  d.setDate(d.getDate() + days)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function openStockOut() {
  stockOutForm.mode = 'check_out'
  stockOutForm.employeeId = null
  stockOutForm.userName = ''
  stockOutForm.departmentId = null
  stockOutForm.expectedReturnDate = defaultReturnDate()
  stockOutForm.remark = ''
  stockOutEmployee.value = null
  stockOutDialogVisible.value = true
}

/** 选中使用人后记录其园区/部门，并自动带出其部门（园区一致时） */
function onStockOutEmployeeSelect(emp: any | null) {
  if (!emp) {
    stockOutEmployee.value = null
    return
  }
  stockOutEmployee.value = { campusId: emp.campusId ?? null, departmentId: emp.department?.id ?? null }
  // 自动填充使用人所在部门；若之前选过其他园区的部门，这里会被覆盖，避免残留非法值
  if (emp.department?.id) {
    stockOutForm.departmentId = emp.department.id
  } else if (deptCampusIdOf(stockOutForm.departmentId) !== (emp.campusId ?? null)) {
    stockOutForm.departmentId = null
  }
}

function openTransfer() {
  // 在库资产默认走「在库调拨」，使用中资产默认走「使用中调拨」
  const isStock = asset.value?.status === 'in_stock'
  transferForm.mode = isStock ? 'stock_transfer' : 'transfer'
  transferForm.employeeId = asset.value?.currentEmployeeId ?? null
  transferForm.userName = asset.value?.currentUserName ?? ''
  // 在库调拨必须换部门，预填当前部门会被后端判为「目标部门与当前部门一致」；
  // 使用中调拨保留原部门作为起点（换人可不换部门）。
  transferForm.departmentId = isStock ? null : (asset.value?.department?.id ?? null)
  transferForm.remark = ''
  transferEmployee.value = asset.value?.currentEmployeeId
    ? {
        campusId:
          asset.value?.currentEmployee?.campusId ?? asset.value?.department?.campus?.id ?? null,
        departmentId: asset.value?.department?.id ?? null,
      }
    : null
  transferDialogVisible.value = true
}

/** 选中领用人后记录其园区/部门，并在园区一致时自动带出其部门 */
function onTransferEmployeeSelect(emp: any | null) {
  if (!emp) {
    transferEmployee.value = null
    return
  }
  transferEmployee.value = { campusId: emp.campusId ?? null, departmentId: emp.department?.id ?? null }
  if (emp.department?.id) {
    transferForm.departmentId = emp.department.id
  } else if (deptCampusIdOf(transferForm.departmentId) !== (emp.campusId ?? null)) {
    transferForm.departmentId = null
  }
}

/** 切换调拨类型时重置部门，避免把上一种模式的部门带进另一种模式 */
function onTransferModeChange() {
  transferForm.departmentId =
    transferForm.mode === 'stock_transfer' ? null : (asset.value?.department?.id ?? null)
}

function openRepair() {
  if (asset.value?.status === 'in_repair') {
    repairDoneForm.repairResult = 'fixed'
    repairDoneForm.repairCost = 0
    repairDoneForm.remark = ''
  } else {
    repairForm.faultDescription = ''
    repairForm.repairVendor = ''
    repairForm.remark = ''
  }
  repairDialogVisible.value = true
}

function openRetire() {
  retireForm.remark = ''
  retireDialogVisible.value = true
}

function openEditCore() {
  if (!asset.value) return
  Object.assign(editCoreForm, {
    assetCode: asset.value.assetCode ?? '',
    serialNumber: asset.value.serialNumber ?? '',
    brand: asset.value.brand ?? '',
    model: asset.value.model ?? '',
    os: asset.value.os ?? '',
    cpu: asset.value.cpu ?? '',
    memory: asset.value.memory ?? '',
    storage: asset.value.storage ?? '',
    batchId: asset.value.batchId ?? null,
    remark: asset.value.remark ?? '',
  })
  editCoreDialogVisible.value = true
}

async function submitEditCore() {
  if (!asset.value) return
  if (!editCoreForm.assetCode?.trim()) return ElMessage.error('电脑编号不能为空')
  if (!editCoreForm.serialNumber?.trim()) return ElMessage.error('序列号不能为空')
  const changed =
    editCoreForm.assetCode.trim() !== String(asset.value.assetCode ?? '') ||
    editCoreForm.serialNumber.trim() !== String(asset.value.serialNumber ?? '') ||
    String(editCoreForm.brand ?? '') !== String(asset.value.brand ?? '') ||
    String(editCoreForm.model ?? '') !== String(asset.value.model ?? '') ||
    String(editCoreForm.os ?? '') !== String(asset.value.os ?? '') ||
    String(editCoreForm.cpu ?? '') !== String(asset.value.cpu ?? '') ||
    String(editCoreForm.memory ?? '') !== String(asset.value.memory ?? '') ||
    String(editCoreForm.storage ?? '') !== String(asset.value.storage ?? '') ||
    String(editCoreForm.remark ?? '') !== String(asset.value.remark ?? '') ||
    Number(editCoreForm.batchId ?? 0) !== Number(asset.value.batchId ?? 0)
  if (!changed) return ElMessage.warning('未检测到变更')

  // 仅当模板字段发生变化时才解绑模板；仅改编号/序列号不应影响模板关联。
  const shouldDetachTemplate =
    String(editCoreForm.brand ?? '') !== String(asset.value.brand ?? '') ||
    String(editCoreForm.model ?? '') !== String(asset.value.model ?? '') ||
    String(editCoreForm.os ?? '') !== String(asset.value.os ?? '') ||
    String(editCoreForm.cpu ?? '') !== String(asset.value.cpu ?? '') ||
    String(editCoreForm.memory ?? '') !== String(asset.value.memory ?? '') ||
    String(editCoreForm.storage ?? '') !== String(asset.value.storage ?? '')

  // 高风险强提示：要求再次确认
  const ok = window.confirm(
    '高风险操作：你正在修改资产关键标识（编号/序列号/品牌等）。这会影响后续追溯与对账，确定继续吗？',
  )
  if (!ok) return

  submittingEditCore.value = true
  try {
    await apiRequest(`/api/assets/${assetId}`, {
      method: 'PUT',
      body: {
        version: asset.value.version,
        forceCustom: shouldDetachTemplate,
        assetCode: editCoreForm.assetCode.trim(),
        serialNumber: editCoreForm.serialNumber.trim(),
        brand: editCoreForm.brand ?? '',
        model: editCoreForm.model ?? '',
        os: editCoreForm.os ?? '',
        cpu: editCoreForm.cpu ?? '',
        memory: editCoreForm.memory ?? '',
        storage: editCoreForm.storage ?? '',
        batchId: editCoreForm.batchId ?? null,
        remark: editCoreForm.remark ?? '',
        currentUserName: asset.value.currentUserName ?? '',
        departmentId: asset.value.departmentId,
        deviceType: asset.value.deviceType,
      },
    })
    ElMessage.success('关键信息修改成功')
    editCoreDialogVisible.value = false
    await reload()
  } catch (e: any) {
    ElMessage.error(e?.message ?? '修改失败')
  } finally {
    submittingEditCore.value = false
  }
}

async function submitStockOut() {
  if (!asset.value) return
  const userName = String(stockOutForm.userName ?? '').trim()
  if (!userName) return ElMessage.error('请填写使用人')
  if (!stockOutForm.departmentId) return ElMessage.error('请选择部门')
  if (stockOutCampusConflict.value) {
    return ElMessage.error(
      `使用人「${userName}」属于${stockOutEmployeeCampusName.value}，与所选部门所属的` +
        `${stockOutDeptCampusName.value}不一致，请改选${stockOutEmployeeCampusName.value}下的部门`,
    )
  }
  if (stockOutForm.mode === 'lend' && !stockOutForm.expectedReturnDate)
    return ElMessage.error('请选择预计归还日期')

  const isLend = stockOutForm.mode === 'lend'
  const isAssign = stockOutForm.mode === 'assign'
  const endpoint = isLend
    ? '/api/operations/lend'
    : isAssign
      ? '/api/operations/assign'
      : '/api/operations/check-out'
  const payload: any = {
    requestId: uuid(),
    assetId,
    userName,
    employeeId: stockOutForm.employeeId ?? undefined,
    departmentId: stockOutForm.departmentId,
    remark: stockOutForm.remark || undefined,
  }
  if (isLend) {
    payload.expectedReturnDate = new Date(`${stockOutForm.expectedReturnDate}T00:00:00`).toISOString()
  }
  const deptLabel = formatDepartmentDisplayLabel(
    stockOutForm.departmentId,
    departments.value,
    campuses.value,
  )

  submittingStockOut.value = true
  try {
    let result: any
    try {
      result = await apiRequest<any>(endpoint, { method: 'POST', body: payload })
    } catch (e: any) {
      if (!isAssign && e?.status === 409 && e?.code === 'ONE_PERSON_ONE_DEVICE_CONFLICT') {
        const conflicts = e?.details?.conflicts ?? []
        const preview = Array.isArray(conflicts)
          ? conflicts
              .slice(0, 5)
              .map((x: any) => x.assetCode)
              .filter(Boolean)
              .join('、')
          : ''
        await ElMessageBox.confirm(
          `检测到「${userName}」已持有电脑（${preview || '已有资产'}）。是否继续？`,
          '一人一机冲突警告',
          { type: 'warning', confirmButtonText: '继续', cancelButtonText: '取消' },
        )
        payload.requestId = uuid()
        payload.ignoreConflict = true
        result = await apiRequest<any>(endpoint, { method: 'POST', body: payload })
      } else {
        throw e
      }
    }

    stockOutDialogVisible.value = false
    if (isAssign) {
      ElMessage.success('分配成功，设备已进入待领用')
      await reload()
      return
    }
    ElMessage.success(
      isLend ? '借出成功，请让借用人扫码签名确认' : '出库成功，请让领用人扫码签名确认',
    )
    await showSignQr(
      resolveRecordIdFromOpResult(result),
      userName,
      stockOutForm.departmentId,
      stockOutForm.remark || '',
      isLend ? 'lend' : 'check_out',
    )
    await reload()
  } catch (e: any) {
    if (e?.message) ElMessage.error(e.message)
  } finally {
    submittingStockOut.value = false
  }
}

async function submitTransfer() {
  if (!asset.value) return
  if (!transferForm.departmentId) return ElMessage.error('请选择目标部门')

  if (transferForm.mode === 'stock_transfer') {
    if (transferForm.departmentId === asset.value.departmentId)
      return ElMessage.warning('目标部门与当前部门一致')
    submittingTransfer.value = true
    try {
      await apiRequest<any>('/api/operations/stock-transfer', {
        method: 'POST',
        body: {
          requestId: uuid(),
          assetId,
          departmentId: transferForm.departmentId,
          remark: transferForm.remark || undefined,
        },
      })
      ElMessage.success('在库调拨成功')
      transferDialogVisible.value = false
      await reload()
    } catch (e: any) {
      ElMessage.error(e?.message ?? '在库调拨失败')
    } finally {
      submittingTransfer.value = false
    }
    return
  }

  if (!transferForm.userName?.trim()) return ElMessage.error('请填写领用人')
  if (transferCampusConflict.value) {
    return ElMessage.error(
      `领用人「${transferForm.userName}」属于${transferEmployeeCampusName.value}，与目标部门所属的` +
        `${transferDeptCampusName.value}不一致，请改选${transferEmployeeCampusName.value}下的部门`,
    )
  }

  submittingTransfer.value = true
  try {
    const result = await apiRequest<any>('/api/operations/transfer', {
      method: 'POST',
      body: {
        requestId: uuid(),
        assetId,
        userName: transferForm.userName.trim(),
        employeeId: transferForm.employeeId ?? undefined,
        departmentId: transferForm.departmentId,
        remark: transferForm.remark || undefined,
      },
    })
    ElMessage.success('调拨已提交，请让接收人扫码签名确认')
    transferDialogVisible.value = false
    await showSignQr(
      resolveRecordIdFromOpResult(result),
      transferForm.userName.trim(),
      transferForm.departmentId,
      transferForm.remark || '',
      'transfer',
    )
    await reload()
  } catch (e: any) {
    ElMessage.error(e?.message ?? '调拨失败')
  } finally {
    submittingTransfer.value = false
  }
}

async function submitRepair() {
  if (!asset.value) return
  if (asset.value.status === 'in_repair') return submitRepairDone()
  if (asset.value.status === 'retired') return ElMessage.error('已报废资产不能送修')
  if (!repairForm.faultDescription?.trim()) return ElMessage.error('请填写故障描述')
  if (!repairForm.repairVendor?.trim()) return ElMessage.error('请填写维修商')

  submittingRepair.value = true
  try {
    await apiRequest('/api/operations/repair', {
      method: 'POST',
      body: {
        requestId: uuid(),
        assetId,
        faultDescription: repairForm.faultDescription.trim(),
        repairVendor: repairForm.repairVendor.trim(),
        remark: repairForm.remark || undefined,
      },
    })
    ElMessage.success('送修成功')
    repairDialogVisible.value = false
    await reload()
  } catch (e: any) {
    ElMessage.error(e?.message ?? '送修失败')
  } finally {
    submittingRepair.value = false
  }
}

async function submitRepairDone() {
  if (!asset.value) return
  submittingRepairDone.value = true
  try {
    await apiRequest('/api/operations/repair-done', {
      method: 'POST',
      body: {
        requestId: uuid(),
        assetId,
        repairResult: repairDoneForm.repairResult,
        repairCost: Number(repairDoneForm.repairCost),
        remark: repairDoneForm.remark || undefined,
      },
    })
    ElMessage.success('维修完成成功')
    repairDialogVisible.value = false
    await reload()
  } catch (e: any) {
    ElMessage.error(e?.message ?? '维修完成失败')
  } finally {
    submittingRepairDone.value = false
  }
}

async function submitRetire() {
  if (!asset.value) return
  submittingRetire.value = true
  try {
    await apiRequest('/api/operations/retire', {
      method: 'POST',
      body: {
        requestId: uuid(),
        assetId,
        remark: retireForm.remark || undefined,
      },
    })
    ElMessage.success('报废成功')
    retireDialogVisible.value = false
    await reload()
  } catch (e: any) {
    ElMessage.error(e?.message ?? '报废失败')
  } finally {
    submittingRetire.value = false
  }
}

const manualRecordVisible = ref(false)
const manualRecordSubmitting = ref(false)
const manualRecordForm = ref({
  employeeId: null as number | null,
  userName: '',
  departmentId: null as number | null,
  actionDate: null as Date | null,
  remark: '',
})
const manualRecordCampusId = computed(() => {
  const department = departments.value.find(
    (item) => item.id === manualRecordForm.value.departmentId,
  )
  return (
    department?.campusId ??
    asset.value?.department?.campusId ??
    asset.value?.department?.campus?.id ??
    null
  )
})

const resetSignatureVisible = ref(false)
const resetSignatureSubmitting = ref(false)
const resetSignatureRemark = ref('')
const resetSignatureRecord = ref<{ id: number; userName?: string; assetCode?: string } | null>(null)

function openResetSignature(record: any) {
  resetSignatureRecord.value = {
    id: Number(record.id ?? record.recordId),
    userName: record.userName,
    assetCode: asset.value?.assetCode,
  }
  resetSignatureRemark.value = ''
  resetSignatureVisible.value = true
}

async function submitResetSignature() {
  const target = resetSignatureRecord.value
  if (!target?.id) return
  resetSignatureSubmitting.value = true
  try {
    await apiRequest('/api/operations/reset-signature', {
      method: 'POST',
      body: {
        requestId: `reset-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        recordId: target.id,
        remark: resetSignatureRemark.value.trim() || undefined,
      },
    })
    ElMessage.success('已作废原签字，等待重新签收')
    resetSignatureVisible.value = false
    resetSignatureRecord.value = null
    await reload()
  } catch (e: any) {
    ElMessage.error(e?.message ?? '重置签字失败')
  } finally {
    resetSignatureSubmitting.value = false
  }
}

async function submitManualRecord() {
  const { employeeId, userName, departmentId, actionDate, remark } = manualRecordForm.value
  if (!userName.trim()) return ElMessage.warning('请输入使用人')
  if (!departmentId) return ElMessage.warning('请选择部门')
  if (!actionDate) return ElMessage.warning('请选择使用日期')

  manualRecordSubmitting.value = true
  try {
    await apiRequest('/api/operations/manual-record', {
      method: 'POST',
      body: {
        requestId: `manual-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        assetId,
        userName: userName.trim(),
        employeeId: employeeId ?? undefined,
        departmentId,
        actionDate: actionDate.toISOString(),
        remark: remark.trim() || undefined,
      },
    })
    ElMessage.success('补录成功')
    manualRecordVisible.value = false
    manualRecordForm.value = {
      employeeId: null,
      userName: '',
      departmentId: null,
      actionDate: null,
      remark: '',
    }
    await reload()
  } catch (e: any) {
    ElMessage.error(e?.message ?? '补录失败')
  } finally {
    manualRecordSubmitting.value = false
  }
}

async function clearManualRecords() {
  if (!asset.value || !manualRecordCount.value) return
  try {
    await ElMessageBox.confirm(
      `确认清空 ${manualRecordCount.value} 条手动补录历史？真实流转记录不会受影响。`,
      '高风险操作',
      { type: 'error', confirmButtonText: '确认清空', cancelButtonText: '取消' },
    )
    await apiRequest(`/api/assets/${assetId}/manual-records`, { method: 'DELETE' })
    ElMessage.success('补录历史已清空')
    await reload()
  } catch (e: any) {
    if (e?.message) ElMessage.error(e.message)
  }
}

async function deleteAsset() {
  if (!asset.value) return
  const assetCode = String(asset.value.assetCode ?? '')
  try {
    const { value } = await ElMessageBox.prompt(
      `将永久删除资产、流转、维修和调拨消息数据。请输入资产编号 ${assetCode} 确认。`,
      '删除资产',
      {
        type: 'error',
        confirmButtonText: '永久删除',
        cancelButtonText: '取消',
        inputPlaceholder: assetCode,
      },
    )
    if (String(value).trim() !== assetCode) {
      ElMessage.error('资产编号不匹配，已取消删除')
      return
    }
    await apiRequest(`/api/assets/${assetId}`, { method: 'DELETE' })
    ElMessage.success('资产数据已删除')
    await router.push('/assets')
  } catch (e: any) {
    if (e?.message) ElMessage.error(e.message)
  }
}

onMounted(async () => {
  if (!Number.isFinite(assetId) || assetId <= 0) {
    ElMessage.error('无效的资产 ID')
    router.push('/assets')
    return
  }
  await reload()
  if (canOperations.value) await loadDepartments()
  // 加载外网地址配置
  await loadExternalBaseUrl()
  hasExternalUrl.value = !!getCachedExternalBaseUrl()
})
</script>

<style scoped>
.detail-page {
  padding: 24px;
}

.detail-top-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
  flex-wrap: wrap;
}

.detail-id-hint {
  color: var(--ca-text-muted);
  font-size: 13px;
}

.detail-top-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}

.action-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin-top: 14px;
}

/* 窄屏降级为两列 / 一列，避免卡片被压得过窄 */
@media (max-width: 1200px) {
  .action-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 720px) {
  .action-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

.action-grid :deep(.el-card) {
  height: 100%;
}

.action-grid :deep(.el-card__body) {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.action-grid :deep(.el-card__body > .el-button) {
  margin-top: auto;
}

.mode-hint {
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}

.picker-info {
  margin-top: 2px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-color-primary);
}

.timeline-title {
  font-weight: 700;
}

.timeline-body {
  margin-top: 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  padding: 10px 12px;
  background: var(--el-fill-color-extra-light);
}

.timeline-meta {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.timeline-remark {
  margin-top: 8px;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  color: var(--el-text-color-regular);
  line-height: 1.6;
}

.timeline-label {
  flex: 0 0 auto;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.timeline-value {
  white-space: pre-wrap;
  word-break: break-word;
}

.timeline-signature {
  margin-top: 8px;
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.signature-img {
  max-width: 280px;
  max-height: 120px;
  border: 1px solid var(--ca-border-light);
  border-radius: 6px;
  background: #fff;
}

.timeline-unsigned {
  margin-top: 8px;
}

.timeline-undo {
  margin-top: 8px;
}

.pending-sign-hint {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
  padding: 8px 12px;
  border-radius: 8px;
  background: #fef3c7;
  border: 1px solid #fcd34d;
  color: #92400e;
  font-size: 13px;
  font-weight: 600;
}

.pending-link-mode {
  margin-right: 4px;
}

.borrow-return-hint {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  padding: 8px 12px;
  border-radius: 8px;
  background: var(--ca-warning-bg);
  border: 1px solid var(--ca-warning-light);
  color: #92400e;
  font-size: 13px;
  font-weight: 600;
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

.employee-link {
  color: inherit;
  text-decoration: none;
}
.employee-link:hover {
  text-decoration: underline;
}
.employee-no {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  margin-left: 2px;
}
</style>
