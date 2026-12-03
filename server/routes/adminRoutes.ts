import { Router, Response, NextFunction } from 'express';
import { supabaseAdmin } from '../../src/lib/supabase';
import { AuthenticatedRequest, AppError } from '../types';
import { authenticateToken } from '../middleware/auth';
import { requireAdminOrDeptAdmin } from '../middleware/roleGuard';

const router = Router();

// Apply auth middleware to all admin routes
router.use(authenticateToken as any);
router.use(requireAdminOrDeptAdmin as any);

// API Route for Admin to test API connection
router.post('/test-connection', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { baseUrl, apiKey, provider } = req.body;
    if (!baseUrl || !apiKey) {
      return res.status(400).json({ success: false, message: "Missing baseUrl or apiKey" });
    }
    
    let targetUrl = `${baseUrl.replace(/\/+$/, '')}`;
    targetUrl = targetUrl.replace(/\/v1beta\/?$/, '').replace(/\/v1\/?$/, '');
    
    let testMethod = 'GET';
    let body: any = undefined;
    targetUrl += "/v1/models";
    
    const headers: any = {
      "Authorization": `Bearer ${apiKey}`
    };

    const fetchOptions: any = { headers, method: testMethod };
    if (body) fetchOptions.body = body;

    const response = await fetch(targetUrl, fetchOptions);
    if (!response.ok) {
        const errText = await response.text();
        let parsedErr = errText;
        try {
           let j = JSON.parse(errText);
           if (j.error && j.error.message) parsedErr = j.error.message;
        } catch(e) {}
        return res.status(200).json({ success: false, status: response.status, message: `(${response.status}) ${parsedErr.slice(0, 300)}` });
    }
    await response.json();
    return res.json({ success: true, message: "通信测试成功" });
  } catch (err: any) {
    next(err);
  }
});

// API Route to refund points for failed image generation
router.post('/refund-log', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const adminUser = req.user!;
    const { logId, comment = "生图失败，人工纠偏核减" } = req.body;
    if (!logId) {
      throw new AppError('Missing logId', 400, 'BAD_REQUEST');
    }

    // 1. Fetch the usage log
    const { data: log, error: logError } = await supabaseAdmin
      .from('usage_logs')
      .select('*')
      .eq('id', logId)
      .single();

    if (logError || !log) {
      throw new AppError('Log not found', 404, 'NOT_FOUND');
    }

    // 2. Department isolation check for dept_admin
    if (adminUser.role === 'dept_admin') {
      const { data: userProfile } = await supabaseAdmin
        .from('profiles')
        .select('dept_id')
        .eq('id', log.user_id)
        .single();

      if (!userProfile || userProfile.dept_id !== adminUser.departmentId) {
        throw new AppError('Forbidden: You can only refund users from your own department', 403, 'FORBIDDEN');
      }
    }

    // 3. Double-refund prevention
    if (log.tokens_used <= 0) {
      throw new AppError('This log has already been refunded or holds 0 points', 400, 'BAD_REQUEST');
    }

    // 4. Fetch user's current profile balance/use
    const { data: userProfile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('quota_used, username')
      .eq('id', log.user_id)
      .single();

    if (profileError || !userProfile) {
      throw new AppError('User profile not found', 404, 'NOT_FOUND');
    }

    const refundPoints = log.tokens_used;
    const originUsed = userProfile.quota_used || 0;
    const targetUsed = Math.max(0, originUsed - refundPoints);

    // 5. Update user profile to deduct their quota_used
    const { error: profileUpdateError } = await supabaseAdmin
      .from('profiles')
      .update({ quota_used: targetUsed })
      .eq('id', log.user_id);

    if (profileUpdateError) {
      throw new AppError(`Profile update failed: ${profileUpdateError.message}`, 500, 'DATABASE_ERROR');
    }

    // 6. Update usage log to set tokens_used and cost_usd to 0, and prepend a tag
    const updatedModelName = `[已核退-${comment}] ` + log.model;
    const { error: logUpdateError } = await supabaseAdmin
      .from('usage_logs')
      .update({
        tokens_used: 0,
        cost_usd: 0,
        model: updatedModelName.slice(0, 250)
      })
      .eq('id', logId);

    if (logUpdateError) {
      // Rollback user balance if database update failed
      await supabaseAdmin.from('profiles').update({ quota_used: originUsed }).eq('id', log.user_id);
      throw new AppError(`Usage log update failed: ${logUpdateError.message}`, 500, 'DATABASE_ERROR');
    }

    console.log(`[Billing Audit] Refunded user ${userProfile.username} (${log.user_id}) for log ${logId}: ${refundPoints} points refunded.`);

    return res.json({
      success: true,
      message: `成功退还 ${userProfile.username} ${refundPoints}点额度，已核回为 0 点。`,
      pointsReturned: refundPoints
    });
  } catch (err) {
    next(err);
  }
});

// API Route for Admin or Dept Admin to create a user account
router.post('/create-user', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const adminUser = req.user!;
    const { employeeId, password, username, quotaLimit, dept_id } = req.body;

    if (!employeeId || !password) {
      throw new AppError('Missing employeeId or password.', 400, 'BAD_REQUEST');
    }

    let targetDeptId = dept_id;
    if (adminUser.role === 'dept_admin') {
      targetDeptId = adminUser.departmentId;
    }

    // 1. Create auth user with Admin SDK
    const authResponse = await supabaseAdmin.auth.admin.createUser({
      email: `${employeeId}@manwah.com`,
      password: password,
      email_confirm: true 
    });

    if (authResponse.error) {
      throw new AppError(authResponse.error.message, 400, 'CREATE_USER_FAILED');
    }

    // 2. Update profile with extra info
    if (authResponse.data?.user?.id) {
      const updatePayload: any = { 
        employee_id: employeeId, 
        username: username || employeeId, 
        quota_limit: quotaLimit ? parseInt(quotaLimit) : 100000 
      };
      
      if (targetDeptId) {
        updatePayload.dept_id = targetDeptId;
      }

      const { error: profileError } = await supabaseAdmin
        .from('profiles')
        .update(updatePayload)
        .eq('id', authResponse.data.user.id);

      if (profileError) {
        console.error("Profile update error:", profileError);
      }
    }

    return res.status(200).json({ success: true, user: authResponse.data.user });
  } catch (err) {
    next(err);
  }
});

// API Route for Admin to reset a user's password
router.post('/reset-password', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const adminUser = req.user!;
    const { userId, newPassword } = req.body;

    if (!userId || !newPassword) {
      throw new AppError('Missing userId or newPassword.', 400, 'BAD_REQUEST');
    }

    // If dept_admin, verify target user belongs to the same department
    if (adminUser.role === 'dept_admin') {
      const { data: targetProfile } = await supabaseAdmin
        .from('profiles')
        .select('dept_id')
        .eq('id', userId)
        .single();
      
      if (!targetProfile || targetProfile.dept_id !== adminUser.departmentId) {
        throw new AppError('Forbidden: You can only manage users in your own department.', 403, 'FORBIDDEN');
      }
    }

    const authResponse = await supabaseAdmin.auth.admin.updateUserById(userId, {
      password: newPassword
    });

    if (authResponse.error) {
      throw new AppError(authResponse.error.message, 400, 'RESET_PASSWORD_FAILED');
    }

    return res.status(200).json({ success: true });
  } catch (err) {
    next(err);
  }
});

// profiles 表对 authenticated 角色没有 UPDATE 权限（防止用户自改额度），
// 所以部门 / 启停 / 额度调整都必须走服务端 service role。
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function assertCanManage(adminUser: NonNullable<AuthenticatedRequest['user']>, userIds: string[]) {
  if (adminUser.role !== 'dept_admin') return;
  const { data, error } = await supabaseAdmin.from('profiles').select('id, dept_id').in('id', userIds);
  if (error) throw new AppError(error.message, 500, 'PROFILE_LOOKUP_FAILED');
  if (!data || data.length !== userIds.length || data.some((p) => p.dept_id !== adminUser.departmentId)) {
    throw new AppError('Forbidden: You can only manage users in your own department.', 403, 'FORBIDDEN');
  }
}

async function normalizeDeptId(raw: unknown): Promise<string | null> {
  if (raw === null || raw === '' || raw === 'null' || raw === undefined) return null;
  if (typeof raw !== 'string' || !UUID_RE.test(raw)) throw new AppError('Invalid dept_id', 400, 'BAD_REQUEST');
  const { data } = await supabaseAdmin.from('department_configs').select('id').eq('id', raw).maybeSingle();
  if (!data) throw new AppError('Department not found', 400, 'BAD_REQUEST');
  return raw;
}

const BAN_FOREVER = '876000h'; // 约 100 年

// 被封禁账号的 id 列表（auth.users.banned_until 在未来），部门管理员只看本部门
router.get('/users/banned', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const adminUser = req.user!;
    const now = Date.now();
    const banned: string[] = [];
    for (let page = 1; page <= 50; page++) {
      const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw new AppError(error.message, 500, 'LIST_USERS_FAILED');
      for (const u of data.users) {
        const until = (u as { banned_until?: string | null }).banned_until;
        if (until && Date.parse(until) > now) banned.push(u.id);
      }
      if (data.users.length < 1000) break;
    }
    let ids = banned;
    if (adminUser.role === 'dept_admin' && ids.length > 0) {
      const { data } = await supabaseAdmin.from('profiles').select('id').in('id', ids).eq('dept_id', adminUser.departmentId || '');
      ids = (data || []).map((p) => p.id);
    }
    return res.json({ success: true, userIds: ids });
  } catch (err) {
    next(err);
  }
});

// 批量调整部门（仅系统管理员）
router.post('/users/batch-dept', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const adminUser = req.user!;
    if (adminUser.role !== 'admin') throw new AppError('Forbidden: only admin can change departments.', 403, 'FORBIDDEN');
    const { userIds, dept_id } = req.body || {};
    if (!Array.isArray(userIds) || userIds.length === 0 || !userIds.every((id) => typeof id === 'string' && UUID_RE.test(id))) {
      throw new AppError('Invalid userIds', 400, 'BAD_REQUEST');
    }
    const deptId = await normalizeDeptId(dept_id);
    const { data, error } = await supabaseAdmin.from('profiles').update({ dept_id: deptId }).in('id', userIds).select('id');
    if (error) throw new AppError(error.message, 500, 'UPDATE_FAILED');
    return res.json({ success: true, updated: data?.length || 0 });
  } catch (err) {
    next(err);
  }
});

// 单个用户：部门 / 启停 / 额度增减
router.patch('/users/:userId', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const adminUser = req.user!;
    const userId = String(req.params.userId);
    if (!UUID_RE.test(userId)) throw new AppError('Invalid userId', 400, 'BAD_REQUEST');
    await assertCanManage(adminUser, [userId]);

    const body = req.body || {};
    const patch: Record<string, unknown> = {};

    if ('dept_id' in body) {
      if (adminUser.role !== 'admin') throw new AppError('Forbidden: only admin can change departments.', 403, 'FORBIDDEN');
      patch.dept_id = await normalizeDeptId(body.dept_id);
    }
    let banChange: boolean | undefined;
    if ('is_active' in body) {
      if (typeof body.is_active !== 'boolean') throw new AppError('Invalid is_active', 400, 'BAD_REQUEST');
      if (!body.is_active && userId === adminUser.id) throw new AppError('不能封禁自己的账号', 400, 'BAD_REQUEST');
      banChange = !body.is_active;
    }
    if ('quota_delta' in body) {
      const delta = Number(body.quota_delta);
      if (!Number.isFinite(delta) || !Number.isInteger(delta)) throw new AppError('Invalid quota_delta', 400, 'BAD_REQUEST');
      const { data: target, error } = await supabaseAdmin.from('profiles').select('quota_limit').eq('id', userId).single();
      if (error || !target) throw new AppError('User not found', 404, 'NOT_FOUND');
      patch.quota_limit = Math.max(0, (target.quota_limit || 0) + delta);
    }
    if (Object.keys(patch).length === 0 && banChange === undefined) throw new AppError('Nothing to update', 400, 'BAD_REQUEST');

    // 封禁用 Supabase Auth 自带的 ban：被封账号无法登录、无法刷新令牌；服务端鉴权也会拒绝（见 middleware/auth.ts）
    if (banChange !== undefined) {
      const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, { ban_duration: banChange ? BAN_FOREVER : 'none' });
      if (error) throw new AppError(error.message, 500, 'BAN_UPDATE_FAILED');
    }

    let data: unknown = null;
    if (Object.keys(patch).length > 0) {
      const result = await supabaseAdmin.from('profiles').update(patch).eq('id', userId).select('id, dept_id, quota_limit').single();
      if (result.error) throw new AppError(result.error.message, 500, 'UPDATE_FAILED');
      data = result.data;
    }
    return res.json({ success: true, user: data, ...(banChange !== undefined ? { is_active: !banChange } : {}) });
  } catch (err) {
    next(err);
  }
});

// API Route for Admin to delete a user
router.delete('/users/:userId', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const adminUser = req.user!;
    const { userId } = req.params;

    // If dept_admin, verify target user belongs to the same department
    if (adminUser.role === 'dept_admin') {
      const { data: targetProfile } = await supabaseAdmin
        .from('profiles')
        .select('dept_id')
        .eq('id', userId)
        .single();
      
      if (!targetProfile || targetProfile.dept_id !== adminUser.departmentId) {
        throw new AppError('Forbidden: You can only delete users in your own department.', 403, 'FORBIDDEN');
      }
    }

    // Delete the user from auth.users
    const authResponse = await supabaseAdmin.auth.admin.deleteUser(userId);

    if (authResponse.error) {
      throw new AppError(authResponse.error.message, 400, 'DELETE_USER_FAILED');
    }
    
    // Delete from profiles
    await supabaseAdmin.from('profiles').delete().eq('id', userId);

    return res.status(200).json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
