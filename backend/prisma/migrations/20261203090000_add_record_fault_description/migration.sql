-- 送修流转记录补充故障描述字段
-- 背景：送修时故障描述只写入 RepairRecord，流转历史（AssetRecord）看不到，
-- 资产详情时间线只能显示「备注」。新增 faultDescription 让送修节点完整展示。
--
-- 历史数据策略：
-- 1) /api/operations/repair 会用同一个 Date 同时写 RepairRecord.startDate 与
--    AssetRecord.actionDate，因此按 (assetId, startDate = actionDate) 精确匹配回填；
-- 2) 老数据若时间戳不一致（如人工改库、早期版本），保持 NULL，不猜测故障描述，
--    避免把别的维修记录错挂到本次送修上。
ALTER TABLE "AssetRecord" ADD COLUMN "faultDescription" TEXT;

UPDATE "AssetRecord"
SET "faultDescription" = (
  SELECT r."faultDescription"
  FROM "RepairRecord" r
  WHERE r."assetId" = "AssetRecord"."assetId"
    AND r."startDate" = "AssetRecord"."actionDate"
  ORDER BY r."id" DESC
  LIMIT 1
)
WHERE "AssetRecord"."action" = 'repair'
  AND "AssetRecord"."faultDescription" IS NULL;
