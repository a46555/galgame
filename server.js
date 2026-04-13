import express from 'express';
import cors from 'cors';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import fetch from 'node-fetch';
import multer from 'multer';

// 请求频率限制管理
const rateLimitMap = new Map();
const MAX_REQUESTS_PER_MINUTE = 60; // 每分钟最大请求数
const WINDOW_SIZE_MS = 60 * 1000; // 时间窗口大小（毫秒）

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3001;

// 确保上传目录存在
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// 配置multer
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const extension = path.extname(file.originalname);
    cb(null, file.fieldname + '-' + uniqueSuffix + extension);
  }
});

const upload = multer({ storage: storage });

// 中间件
app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(uploadDir));

// 存储用户数据的文件
const USERS_FILE = path.join(__dirname, 'users.json');
// 存储剧本数据的文件
const SCRIPTS_FILE = path.join(__dirname, 'scripts.json');
// 存储对话历史的文件
const CHAT_HISTORY_FILE = path.join(__dirname, 'chat_history.json');
// 存储充值记录的文件
const RECHARGE_RECORDS_FILE = path.join(__dirname, 'recharge_records.json');
// 存储用户游戏历史的文件
const GAME_HISTORY_FILE = path.join(__dirname, 'game_history.json');
// 存储用户存档的文件
const SAVE_POINTS_FILE = path.join(__dirname, 'save_points.json');

// Token充值套餐配置
const TOKEN_PACKAGES = [
  { id: 'basic', name: '基础包', tokens: 1000, price: 10, description: '1000 Token - 适合轻度使用' },
  { id: 'standard', name: '标准包', tokens: 5000, price: 45, description: '5000 Token - 性价比之选 (9折优惠)' },
  { id: 'premium', name: '高级包', tokens: 12000, price: 100, description: '12000 Token - 重度用户首选 (8.3折优惠)' },
  { id: 'ultimate', name: '至尊包', tokens: 30000, price: 240, description: '30000 Token - 最超值 (8折优惠)' }
];

// 每日互动奖励Token数量
const DAILY_INTERACTION_REWARD = 50;
// 每次互动奖励Token数量
const PER_INTERACTION_REWARD = 5;

// 读取用户数据
function readUsers() {
  try {
    const data = fs.readFileSync(USERS_FILE, 'utf8');
    return JSON.parse(data);
  } catch (error) {
    return [];
  }
}

// 写入用户数据
function writeUsers(users) {
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
}

// 读取剧本数据
function readScripts() {
  try {
    const data = fs.readFileSync(SCRIPTS_FILE, 'utf8');
    return JSON.parse(data);
  } catch (error) {
    return [];
  }
}

// 写入剧本数据
function writeScripts(scripts) {
  fs.writeFileSync(SCRIPTS_FILE, JSON.stringify(scripts, null, 2));
}

// 读取对话历史
function readChatHistory() {
  try {
    const data = fs.readFileSync(CHAT_HISTORY_FILE, 'utf8');
    return JSON.parse(data);
  } catch (error) {
    return {};
  }
}

// 写入对话历史
function writeChatHistory(chatHistory) {
  fs.writeFileSync(CHAT_HISTORY_FILE, JSON.stringify(chatHistory, null, 2));
}

// 读取充值记录
function readRechargeRecords() {
  try {
    const data = fs.readFileSync(RECHARGE_RECORDS_FILE, 'utf8');
    return JSON.parse(data);
  } catch (error) {
    return [];
  }
}

// 写入充值记录
function writeRechargeRecords(records) {
  fs.writeFileSync(RECHARGE_RECORDS_FILE, JSON.stringify(records, null, 2));
}

// 读取游戏历史记录
function readGameHistory() {
  try {
    const data = fs.readFileSync(GAME_HISTORY_FILE, 'utf8');
    return JSON.parse(data);
  } catch (error) {
    return {};
  }
}

// 写入游戏历史记录
function writeGameHistory(gameHistory) {
  fs.writeFileSync(GAME_HISTORY_FILE, JSON.stringify(gameHistory, null, 2));
}

// 读取存档数据
function readSavePoints() {
  try {
    const data = fs.readFileSync(SAVE_POINTS_FILE, 'utf8');
    return JSON.parse(data);
  } catch (error) {
    return {};
  }
}

// 写入存档数据
function writeSavePoints(savePoints) {
  fs.writeFileSync(SAVE_POINTS_FILE, JSON.stringify(savePoints, null, 2));
}

// 生成JWT token
function generateToken(user) {
  return jwt.sign({ id: user.id, username: user.username }, 'secret_key', { expiresIn: '1h' });
}

// 检查请求频率限制
function checkRateLimit(userId) {
  const now = Date.now();
  const userRequests = rateLimitMap.get(userId) || [];
  
  // 过滤掉时间窗口外的请求
  const recentRequests = userRequests.filter(timestamp => now - timestamp < WINDOW_SIZE_MS);
  
  if (recentRequests.length >= MAX_REQUESTS_PER_MINUTE) {
    return false; // 超过限制
  }
  
  // 添加当前请求时间戳
  recentRequests.push(now);
  rateLimitMap.set(userId, recentRequests);
  return true; // 未超过限制
}

// 注册接口
app.post('/api/register', async (req, res) => {
  try {
    const { username, password } = req.body;
    
    if (!username || !password) {
      return res.status(400).json({ message: '用户名和密码不能为空' });
    }
    
    const users = readUsers();
    
    // 检查用户名是否已存在
    if (users.some(user => user.username === username)) {
      return res.status(400).json({ message: '用户名已存在' });
    }
    
    // 加密密码
    const hashedPassword = await bcrypt.hash(password, 10);
    
    // 创建新用户
    const newUser = {
      id: Date.now().toString(),
      username,
      password: hashedPassword,
      balance: 1000 // 初始Token余额
    };
    
    users.push(newUser);
    writeUsers(users);
    
    // 生成token
    const token = generateToken(newUser);
    
    res.status(201).json({ message: '注册成功', user: { id: newUser.id, username: newUser.username }, token });
  } catch (error) {
    res.status(500).json({ message: '注册失败', error: error.message });
  }
});

// 登录接口
app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    
    if (!username || !password) {
      return res.status(400).json({ message: '用户名和密码不能为空' });
    }
    
    const users = readUsers();
    
    // 查找用户
    const user = users.find(user => user.username === username);
    
    if (!user) {
      return res.status(401).json({ message: '用户名或密码错误' });
    }
    
    // 验证密码
    const isPasswordValid = await bcrypt.compare(password, user.password);
    
    if (!isPasswordValid) {
      return res.status(401).json({ message: '用户名或密码错误' });
    }
    
    // 生成token
    const token = generateToken(user);
    
    res.status(200).json({ message: '登录成功', user: { id: user.id, username: user.username, balance: user.balance || 0 }, token });
  } catch (error) {
    res.status(500).json({ message: '登录失败', error: error.message });
  }
});

// 验证token中间件
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  
  if (!token) {
    return res.status(401).json({ message: '未授权' });
  }
  
  jwt.verify(token, 'secret_key', (err, user) => {
    if (err) {
      return res.status(403).json({ message: 'token无效' });
    }
    req.user = user;
    next();
  });
}

// 测试认证接口
app.get('/api/protected', authenticateToken, (req, res) => {
  res.json({ message: '访问成功', user: req.user });
});

// 获取Token充值套餐
app.get('/api/token-packages', (req, res) => {
  res.json({ packages: TOKEN_PACKAGES });
});

// 充值Token
app.post('/api/recharge', authenticateToken, (req, res) => {
  try {
    const { packageId } = req.body;
    
    // 查找套餐
    const pkg = TOKEN_PACKAGES.find(p => p.id === packageId);
    if (!pkg) {
      return res.status(400).json({ message: '无效的套餐ID' });
    }
    
    // 读取用户数据
    const users = readUsers();
    const userIndex = users.findIndex(user => user.id === req.user.id);
    
    if (userIndex === -1) {
      return res.status(404).json({ message: '用户不存在' });
    }
    
    // 增加用户余额
    users[userIndex].balance = (users[userIndex].balance || 0) + pkg.tokens;
    writeUsers(users);
    
    // 记录充值
    const records = readRechargeRecords();
    records.push({
      id: Date.now().toString(),
      userId: req.user.id,
      packageId: pkg.id,
      packageName: pkg.name,
      tokens: pkg.tokens,
      price: pkg.price,
      createdAt: new Date().toISOString()
    });
    writeRechargeRecords(records);
    
    res.json({ 
      message: `成功充值 ${pkg.tokens} Token`, 
      balance: users[userIndex].balance 
    });
  } catch (error) {
    res.status(500).json({ message: '充值失败', error: error.message });
  }
});

// 获取用户充值记录
app.get('/api/recharge-records', authenticateToken, (req, res) => {
  try {
    const records = readRechargeRecords();
    const userRecords = records.filter(record => record.userId === req.user.id);
    res.json({ records: userRecords });
  } catch (error) {
    res.status(500).json({ message: '获取充值记录失败', error: error.message });
  }
});

// 获取用户游戏历史记录
app.get('/api/game-history', authenticateToken, (req, res) => {
  try {
    const gameHistory = readGameHistory();
    const userGameHistory = gameHistory[req.user.id] || [];
    res.json({ history: userGameHistory });
  } catch (error) {
    res.status(500).json({ message: '获取游戏历史记录失败', error: error.message });
  }
});

// 创建存档
app.post('/api/save-points', authenticateToken, (req, res) => {
  try {
    const { name, messages, scriptId } = req.body;
    
    if (!name || !messages || !scriptId) {
      return res.status(400).json({ message: '缺少必要参数' });
    }
    
    const savePoints = readSavePoints();
    const userId = req.user.id;
    
    if (!savePoints[userId]) {
      savePoints[userId] = [];
    }
    
    const newSavePoint = {
      id: Date.now().toString(),
      name,
      timestamp: Date.now(),
      messages,
      scriptId
    };
    
    savePoints[userId].push(newSavePoint);
    writeSavePoints(savePoints);
    
    res.status(201).json({ message: '存档创建成功', savePoint: newSavePoint });
  } catch (error) {
    res.status(500).json({ message: '创建存档失败', error: error.message });
  }
});

// 获取用户存档列表
app.get('/api/save-points', authenticateToken, (req, res) => {
  try {
    const savePoints = readSavePoints();
    const userId = req.user.id;
    const userSavePoints = savePoints[userId] || [];
    
    res.json({ savePoints: userSavePoints });
  } catch (error) {
    res.status(500).json({ message: '获取存档列表失败', error: error.message });
  }
});

// 删除存档
app.delete('/api/save-points/:id', authenticateToken, (req, res) => {
  try {
    const savePointId = req.params.id;
    const savePoints = readSavePoints();
    const userId = req.user.id;
    
    if (savePoints[userId]) {
      const initialLength = savePoints[userId].length;
      savePoints[userId] = savePoints[userId].filter(sp => sp.id !== savePointId);
      
      if (savePoints[userId].length < initialLength) {
        writeSavePoints(savePoints);
        res.json({ message: '存档删除成功' });
      } else {
        res.status(404).json({ message: '存档不存在' });
      }
    } else {
      res.status(404).json({ message: '存档不存在' });
    }
  } catch (error) {
    res.status(500).json({ message: '删除存档失败', error: error.message });
  }
});

// 图片上传接口
app.post('/api/upload', authenticateToken, upload.single('image'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: '请选择要上传的图片' });
    }
    
    // 生成图片URL
    const imageUrl = `http://localhost:3001/uploads/${req.file.filename}`;
    
    res.json({ message: '图片上传成功', url: imageUrl });
  } catch (error) {
    res.status(500).json({ message: '图片上传失败', error: error.message });
  }
});

// 剧本相关接口

// 获取所有剧本
app.get('/api/scripts', (req, res) => {
  try {
    const scripts = readScripts();
    res.json({ scripts });
  } catch (error) {
    res.status(500).json({ message: '获取剧本失败', error: error.message });
  }
});

// 获取单个剧本
app.get('/api/scripts/:id', (req, res) => {
  try {
    const scripts = readScripts();
    const script = scripts.find(script => script.id === req.params.id);
    
    if (!script) {
      return res.status(404).json({ message: '剧本不存在' });
    }
    
    res.json({ script });
  } catch (error) {
    res.status(500).json({ message: '获取剧本失败', error: error.message });
  }
});

// 创建剧本
app.post('/api/scripts', authenticateToken, (req, res) => {
  try {
    const { name, description, cover, aiModel, endings, tasks } = req.body;
    
    if (!name || !description) {
      return res.status(400).json({ message: '剧本名称和描述不能为空' });
    }
    
    const scripts = readScripts();
    
    // 创建新剧本
    const newScript = {
      id: Date.now().toString(),
      name,
      description,
      cover: cover || 'https://trae-api-cn.mchost.guru/api/ide/v1/text_to_image?prompt=script%20killer%20cover&image_size=landscape_16_9',
      aiModel: aiModel || 'free',
      endings: endings || '多种结局取决于你的选择',
      tasks: tasks || [],
      creatorId: req.user.id,
      createdAt: new Date().toISOString()
    };
    
    scripts.push(newScript);
    writeScripts(scripts);
    
    res.status(201).json({ message: '剧本创建成功', script: newScript });
  } catch (error) {
    res.status(500).json({ message: '创建剧本失败', error: error.message });
  }
});

// 更新剧本
app.put('/api/scripts/:id', authenticateToken, (req, res) => {
  try {
    const { name, description, cover, aiModel, endings, tasks } = req.body;
    const scripts = readScripts();
    
    const index = scripts.findIndex(script => script.id === req.params.id);
    
    if (index === -1) {
      return res.status(404).json({ message: '剧本不存在' });
    }
    
    // 检查是否是剧本创建者
    if (scripts[index].creatorId !== req.user.id) {
      return res.status(403).json({ message: '无权限修改此剧本' });
    }
    
    // 更新剧本
    scripts[index] = {
      ...scripts[index],
      name: name || scripts[index].name,
      description: description || scripts[index].description,
      cover: cover || scripts[index].cover,
      aiModel: aiModel || scripts[index].aiModel,
      endings: endings || scripts[index].endings,
      tasks: tasks !== undefined ? tasks : scripts[index].tasks,
      updatedAt: new Date().toISOString()
    };
    
    writeScripts(scripts);
    
    res.json({ message: '剧本更新成功', script: scripts[index] });
  } catch (error) {
    res.status(500).json({ message: '更新剧本失败', error: error.message });
  }
});

// 删除剧本
app.delete('/api/scripts/:id', authenticateToken, (req, res) => {
  try {
    const scripts = readScripts();
    
    const index = scripts.findIndex(script => script.id === req.params.id);
    
    if (index === -1) {
      return res.status(404).json({ message: '剧本不存在' });
    }
    
    // 检查是否是剧本创建者
    if (scripts[index].creatorId !== req.user.id) {
      return res.status(403).json({ message: '无权限删除此剧本' });
    }
    
    scripts.splice(index, 1);
    writeScripts(scripts);
    
    res.json({ message: '剧本删除成功' });
  } catch (error) {
    res.status(500).json({ message: '删除剧本失败', error: error.message });
  }
});

// AI对话代理接口
app.post('/api/ai/chat', authenticateToken, async (req, res) => {
  try {
    const { model, messages, temperature = 0.7, scriptId } = req.body;
    
    if (!messages || !messages.length || !scriptId) {
      return res.status(400).json({ message: '缺少必要参数' });
    }
    
    // 检查请求频率限制
    if (!checkRateLimit(req.user.id)) {
      return res.status(429).json({ message: '请求过于频繁，请稍后再试' });
    }
    
    // 读取剧本信息
    const scripts = readScripts();
    const script = scripts.find(script => script.id === scriptId);
    
    if (!script) {
      return res.status(404).json({ message: '剧本不存在' });
    }
    
    // 读取用户数据
    const users = readUsers();
    const userIndex = users.findIndex(user => user.id === req.user.id);
    
    if (userIndex === -1) {
      return res.status(404).json({ message: '用户不存在' });
    }
    
    // 计算Token消耗
    const tokenCost = script.aiModel === 'premium' ? 10 : 1; // 付费模型消耗10Token，免费模型消耗1Token
    
    // 检查余额
    if (!users[userIndex].balance || users[userIndex].balance < tokenCost) {
      return res.status(400).json({ message: 'Token余额不足' });
    }
    
    // 读取对话历史
    const chatHistory = readChatHistory();
    const userId = req.user.id;
    const historyKey = `${userId}_${scriptId}`;
    
    // 获取历史对话
    let historyMessages = [];
    if (chatHistory[historyKey]) {
      historyMessages = chatHistory[historyKey];
    }
    
    // 构建完整的对话历史，添加剧本简介作为系统提示
    const systemPrompt = {
      role: 'system',
      content: `你是剧本杀游戏的AI角色。以下是剧本信息：\n\n剧本名称：${script.name}\n剧本描述：${script.description}\n\n请根据剧本背景进行对话，保持角色一致性，不要偏离剧本设定。`
    };
    
    const fullMessages = [systemPrompt, ...historyMessages, ...messages];
    
    // 使用智谱AI API
    // 智谱AI API配置
    const API_KEY = '74f7a6e747ed429e9c77439ec3e2773e.qsXh5H8ZtrW292j8';
    const MODEL = 'glm-4.7-flash';
    const apiUrl = 'https://open.bigmodel.cn/api/paas/v4/chat/completions';
    
    // 构建消息数组
    const apiMessages = fullMessages.map(msg => ({
      role: msg.role,
      content: msg.content
    }));
    
    console.log('Sending request to Zhipu AI API...');
    console.log('API Key (first 10 chars):', API_KEY.substring(0, 10) + '...');
    console.log('Model:', MODEL);
    console.log('Messages:', JSON.stringify(apiMessages, null, 2));
    
    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `${API_KEY}`
      },
      body: JSON.stringify({
        model: MODEL,
        messages: apiMessages,
        temperature: temperature,
        max_tokens: 1000
      })
    });
    
    const data = await response.json();
    console.log('API Response:', JSON.stringify(data, null, 2));
    
    if (response.ok && data.choices && data.choices[0] && data.choices[0].message) {
      // 提取AI回复
      const aiResponse = {
        role: 'assistant',
        content: data.choices[0].message.content
      };
      
      // 保存对话历史
      const updatedHistory = [...fullMessages, aiResponse];
      
      // 限制历史对话长度，避免API调用超过token限制
      const maxHistoryLength = 20; // 保留最近20条消息
      if (updatedHistory.length > maxHistoryLength) {
        updatedHistory.splice(0, updatedHistory.length - maxHistoryLength);
      }
      
      chatHistory[historyKey] = updatedHistory;
      writeChatHistory(chatHistory);
      
      // 扣减Token余额
      users[userIndex].balance -= tokenCost;
      
      // 添加互动奖励
      users[userIndex].balance += PER_INTERACTION_REWARD;
      const rewardMessage = ` (互动奖励 +${PER_INTERACTION_REWARD} Token)`;
      
      writeUsers(users);
      
      // 更新游戏历史记录
      const gameHistory = readGameHistory();
      const userGameHistory = gameHistory[req.user.id] || [];
      
      // 查找是否已有该剧本的历史记录
      const existingRecordIndex = userGameHistory.findIndex(record => record.scriptId === scriptId);
      
      if (existingRecordIndex >= 0) {
        // 更新现有记录
        userGameHistory[existingRecordIndex] = {
          ...userGameHistory[existingRecordIndex],
          lastPlayedAt: new Date().toISOString(),
          totalMessages: (userGameHistory[existingRecordIndex].totalMessages || 0) + 1
        };
      } else {
        // 创建新记录
        userGameHistory.push({
          scriptId: scriptId,
          scriptName: script.name,
          scriptDescription: script.description,
          scriptCover: script.cover,
          firstPlayedAt: new Date().toISOString(),
          lastPlayedAt: new Date().toISOString(),
          totalMessages: 1
        });
      }
      
      gameHistory[req.user.id] = userGameHistory;
      writeGameHistory(gameHistory);
      
      // 转换为OpenAI格式的响应
      const openaiFormatResponse = {
        choices: [{
          message: aiResponse
        }],
        balance: users[userIndex].balance, // 返回更新后的余额
        reward: PER_INTERACTION_REWARD,
        cost: tokenCost,
        message: `消耗 ${tokenCost} Token${rewardMessage}`
      };
      
      res.json(openaiFormatResponse);
    } else {
      console.error('API Error:', data);
      res.status(response.status || 500).json({ 
        message: 'AI API调用失败', 
        error: data.error || data.message || '未知错误',
        details: data 
      });
    }
  } catch (error) {
    res.status(500).json({ message: 'AI对话失败', error: error.message });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});