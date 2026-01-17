import express from "express";
import { authenticateToken } from "../auth/auth.js";
import { db } from "../config/database.js";
import {
  requirePermission,
  filterDataByRole,
  auditLog,
  PERMISSIONS,
} from "../middleware/rbac.js";

const router = express.Router();

// Get all health records for authenticated user
router.get(
  "/",
  authenticateToken,
  requirePermission(PERMISSIONS.READ_OWN_RECORDS),
  async (req, res) => {
    try {
      const { page = 1, limit = 10, type, status, patientId } = req.query;
      const offset = (page - 1) * limit;

      let records;
      if (patientId) {
        records = await db.getHealthRecordsByPatientId(patientId, limit, offset);
      } else {
        let query = `
          SELECT hr.*, u.name as user_name 
          FROM health_records hr 
          JOIN users u ON hr.user_id = u.id 
          WHERE hr.user_id = $1
        `;
        const params = [req.user.id];
        let paramCount = 2;

        if (type) {
          query += ` AND hr.record_type = $${paramCount}`;
          params.push(type);
          paramCount++;
        }

        if (status) {
          query += ` AND hr.status = $${paramCount}`;
          params.push(status);
          paramCount++;
        }

        query += ` ORDER BY hr.created_at DESC LIMIT $${paramCount} OFFSET $${paramCount + 1}`;
        params.push(limit, offset);

        const result = await db.query(query, params);

        records = filterDataByRole(result.rows, req.user.role, req.user.id);
      }

      // Count for pagination
      let totalRecords = records.length;
      if (!patientId) {
        let countQuery = "SELECT COUNT(*) FROM health_records WHERE user_id = $1";
        const countParams = [req.user.id];
        if (type) {
          countQuery += " AND record_type = $2";
          countParams.push(type);
        }
        const countResult = await db.query(countQuery, countParams);
        totalRecords = parseInt(countResult.rows[0].count);
      }

      res.json({
        success: true,
        data: records,
        pagination: {
          currentPage: parseInt(page),
          totalPages: Math.ceil(totalRecords / limit),
          totalRecords,
          hasNextPage: page * limit < totalRecords,
          hasPreviousPage: page > 1,
        },
      });
    } catch (error) {
      console.error("❌ Get Health Records Error:", error);
      res.status(500).json({ success: false, message: "Failed to fetch health records" });
    }
  }
);

// Get specific health record by ID
router.get("/:id", authenticateToken, async (req, res) => {
  try {
    const recordId = req.params.id;
    let record;
    if (req.query.patientId) {
      record = await db.getHealthRecordByPatientId(recordId, req.query.patientId);
    } else {
      record = await db.getHealthRecordById(recordId, req.user.id);
    }
    if (!record) {
      return res.status(404).json({ success: false, message: "Health record not found" });
    }
    res.json({ success: true, data: record });
  } catch (error) {
    console.error("❌ Get Health Record Error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch health record" });
  }
});

// Create new health record
router.post("/", authenticateToken, async (req, res) => {
  try {
    const { recordType, title, description, patientId } = req.body;

    if (!recordType || !title) {
      return res.status(400).json({ success: false, message: "Record type and title are required" });
    }

    const recordData = { ...req.body, userId: req.user.id, patientId };
    const newRecord = await db.createHealthRecord(recordData);

    await auditLog("CREATE_HEALTH_RECORD", req.user.id, "health_record", newRecord.id, {
      recordType,
      title,
    });

    res.status(201).json({ success: true, message: "Health record created successfully", data: newRecord });
  } catch (error) {
    console.error("❌ Create Health Record Error:", error);
    res.status(500).json({ success: false, message: "Failed to create health record" });
  }
});

// Update health record
router.put("/:id", authenticateToken, async (req, res) => {
  try {
    const recordId = req.params.id;
    const updateData = { ...req.body };
    delete updateData.userId;
    delete updateData.created_at;

    const updatedRecord = await db.updateHealthRecord(recordId, req.user.id, updateData);

    if (!updatedRecord) {
      return res.status(404).json({ success: false, message: "Health record not found or no changes made" });
    }

    res.json({ success: true, message: "Health record updated successfully", data: updatedRecord });
  } catch (error) {
    console.error("❌ Update Health Record Error:", error);
    res.status(500).json({ success: false, message: "Failed to update health record" });
  }
});

// Delete health record
router.delete("/:id", authenticateToken, async (req, res) => {
  try {
    const recordId = req.params.id;
    const deletedRecord = await db.deleteHealthRecord(recordId, req.user.id);

    if (!deletedRecord) {
      return res.status(404).json({ success: false, message: "Health record not found" });
    }

    res.json({ success: true, message: "Health record deleted successfully", data: deletedRecord });
  } catch (error) {
    console.error("❌ Delete Health Record Error:", error);
    res.status(500).json({ success: false, message: "Failed to delete health record" });
  }
});

// Stats overview
router.get("/stats/overview", authenticateToken, async (req, res) => {
  try {
    const stats = await db.getDashboardStats(req.user.id);
    const recentRecords = await db.getHealthRecordsByUserId(req.user.id, 5, 0);

    const typeStatsQuery = `
      SELECT record_type, COUNT(*) as count 
      FROM health_records 
      WHERE user_id = $1 
      GROUP BY record_type
    `;
    const typeStats = await db.query(typeStatsQuery, [req.user.id]);

    res.json({
      success: true,
      data: {
        overview: stats,
        recentRecords,
        recordsByType: typeStats.rows,
        lastUpdated: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.error("❌ Get Health Records Stats Error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch statistics" });
  }
});

export default router;
