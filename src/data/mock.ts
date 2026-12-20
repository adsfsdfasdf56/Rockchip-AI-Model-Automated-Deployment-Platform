export type TaskType = 'LLM' | 'VL' | '语音' | '检测' | '分类';

export interface Model {
  id: string;
  name: string;
  task: TaskType;
  params: string;
  quant: string;
  size: string;
  downloads: string;
  desc: string;
  fit: '推荐' | '可运行' | '较吃力';
  tags: string[];
}

export const MODELS: Model[] = [
  { id: 'm1', name: 'Qwen2.5-1.5B-Instruct', task: 'LLM', params: '1.5B', quant: 'INT8 / W4A16', size: '1.9 GB', downloads: '2.4M', fit: '推荐', desc: '通义千问轻量指令模型，中英文对话与工具调用表现均衡，适配 RK3576 边缘侧部署。', tags: ['对话', '中文友好'] },
  { id: 'm2', name: 'Qwen2.5-0.5B-Instruct', task: 'LLM', params: '0.5B', quant: 'INT8', size: '0.7 GB', downloads: '1.8M', fit: '推荐', desc: '超轻量指令模型，内存占用极低，适合资源受限场景快速验证部署链路。', tags: ['轻量', '低内存'] },
  { id: 'm3', name: 'Qwen2-VL-2B-Instruct', task: 'VL', params: '2B', quant: 'INT8', size: '2.6 GB', downloads: '986K', fit: '推荐', desc: '视觉语言多模态模型，支持图片理解、OCR 与图表问答，可一键上传图片对话。', tags: ['多模态', '图片输入'] },
  { id: 'm4', name: 'InternVL2-1B', task: 'VL', params: '1B', quant: 'INT8', size: '1.4 GB', downloads: '412K', fit: '可运行', desc: '轻量视觉语言模型，高清图像细粒度理解能力突出。', tags: ['多模态'] },
  { id: 'm5', name: 'Whisper-small', task: '语音', params: '244M', quant: 'INT8', size: '0.5 GB', downloads: '1.2M', fit: '推荐', desc: '多语种语音识别模型，支持音频文件与实时录音输入转写。', tags: ['ASR', '多语种'] },
  { id: 'm6', name: 'SenseVoice-Small', task: '语音', params: '234M', quant: 'INT8', size: '0.5 GB', downloads: '638K', fit: '推荐', desc: '语音理解模型，支持情感与事件识别，中文识别精度高。', tags: ['语音理解'] },
  { id: 'm7', name: 'YOLOv8n', task: '检测', params: '3.2M', quant: 'INT8', size: '6.3 MB', downloads: '3.1M', fit: '推荐', desc: '经典目标检测模型，实时帧率高，适合摄像头流分析与边缘盒子。', tags: ['实时', '低延迟'] },
  { id: 'm8', name: 'YOLO11n', task: '检测', params: '2.6M', quant: 'INT8', size: '5.4 MB', downloads: '1.5M', fit: '推荐', desc: '新一代轻量检测模型，精度与速度较 YOLOv8 进一步提升。', tags: ['实时'] },
  { id: 'm9', name: 'ResNet18', task: '分类', params: '11.7M', quant: 'INT8', size: '11 MB', downloads: '2.2M', fit: '可运行', desc: '图像分类基线模型，结构简洁，常用于部署链路精度校验。', tags: ['基线'] },
  { id: 'm10', name: 'MobileNetV3-Small', task: '分类', params: '2.5M', quant: 'INT8', size: '4.2 MB', downloads: '1.1M', fit: '推荐', desc: '移动端友好分类模型，计算量小，适合常驻后台推理任务。', tags: ['轻量'] },
];

export const TASK_TYPES: Array<'全部' | TaskType> = ['全部', 'LLM', 'VL', '语音', '检测', '分类'];

export const RECOMMENDED_IDS = ['m1', 'm3', 'm5', 'm7', 'm10'];

export const SESSIONS = [
  { id: 's1', title: 'Qwen2-VL 图片问答', model: 'Qwen2-VL-2B', type: 'vl' as const },
  { id: 's2', title: 'Whisper 会议转写', model: 'Whisper-small', type: 'voice' as const },
  { id: 's3', title: 'Qwen2.5 通用对话', model: 'Qwen2.5-1.5B', type: 'llm' as const },
];

export type ModelType = 'vl' | 'voice' | 'llm';

export const CHAT_MODELS: { name: string; type: ModelType; label: string }[] = [
  { name: 'Qwen2-VL-2B', type: 'vl', label: 'VL 图片理解' },
  { name: 'Whisper-small', type: 'voice', label: '语音识别' },
  { name: 'Qwen2.5-1.5B', type: 'llm', label: '文本对话' },
];

export const MOCK_REPLY: Record<ModelType, string> = {
  llm: '你好！我是运行在 RK3576 开发板上的 Qwen2.5-1.5B 模型，当前通过 RKNN 加速推理。你可以问我问题，或让我帮你总结、翻译、写代码。\n\n提示：本对话为 UI 演示的模拟回复，后续将接入板端真实推理服务。',
  vl: '我已收到你上传的图片。画面主体清晰，光线良好。这是一张演示图片——接入真实模型后，我可以为你描述图片内容、提取文字或回答关于图片的问题。',
  voice: '音频已接收（演示模拟）。接入真实模型后，这里将输出语音转写结果，并支持情感与事件识别。',
};
