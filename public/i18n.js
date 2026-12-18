// Only legacy records and service responses need translation. New controls use English directly.
const han = /\p{Script=Han}/u;
const messages = {
  "文件夹": "Folder",
  "打开文件夹": "Open folder",
  "正在备份…": "Backing up…",
  "正在读取备份…": "Loading backups…",
  "无法读取备份历史。": "Could not load backup history.",
  "正在复制资料…": "Copying library…",
  "正在处理任务，请在任务完成后重试。": "Wait for active tasks to finish and try again.",
  "无法访问数据文件夹。请检查位置和读写权限后重试。": "Check the data folder location and permissions and try again.",
  "无法访问数据文件夹": "Data folder unavailable",
  "定时任务已暂停。请确认文件夹仍在原位并允许读写，然后重新连接。": "Scheduled tasks are paused. Check the folder location and permissions, then reconnect.",
  "磁盘空间不足，请清理后重试。": "Free up disk space and try again.",
  "无法打开系统文件夹选择器，请在运行 Newstrack 的电脑上重试。": "Could not open the folder picker. Try again on the computer running Newstrack.",
  "请先完成当前的文件夹选择。": "Finish selecting a folder first.",
  "请选择当前资料库以外的文件夹。": "Choose a folder outside the current library.",
  "该位置已有 Newstrack 文件夹，请另选位置。": "A Newstrack folder already exists here. Choose another location.",
  "文件夹选择已失效，请重新选择。": "This selection has expired. Choose a folder again.",
  "无法打开文件夹。": "Could not open the folder.",
  "找不到该备份。": "Backup not found.",
  "正在切换存储位置，请稍候。": "Storage is busy. Try again shortly.",
  "存储位置已变更": "Storage location changed",
  "存储位置已变更，请刷新页面。": "Storage location changed. Reload to continue.",
  "刷新页面": "Reload",
  "保存": "Save",
  "正在筛选关注方向": "Filtering stories by focus",
  "正在比对历史事实": "Comparing with previous reports",
  "未能获取报道正文，请稍后重试": "Full text unavailable. Please retry later.",
  "总结证据与原文段落不符，请重新生成": "The evidence did not match the original text. Regenerate the briefing.",
  "没有符合关注方向的新闻": "No stories matched your focus.",
  "追踪已暂停": "Tracking paused",
  "关注方向": "Focus",
  "总结类型": "Briefing type",
  "完整总结": "Full briefing",
  "增量总结": "Updates",
  "新增事实": "New fact",
  "已有结论": "Previously reported",
  "补充信息": "Additional detail",
  "信息更正": "Correction",
  "此前": "Previously",
  "完整总结模板": "Full briefing templates",
  "增量总结模板": "Update templates",
  "模板类型": "Template type",
  "模板用途": "Purpose",
  "综合总结": "Overview",
  "事实核查": "Fact check",
  "要闻速览": "News highlights",
  "每日动态": "Daily update",
  "事件进展": "Event progress",
  "立场变化": "Shifts in positions",
  "核查更新": "Fact-check update",
  "每日简讯": "Daily digest",
  "请选择有效的材料起止日期": "Select a valid date range.",
  "请选择完整总结模板": "Choose a full briefing template.",
  "请选择增量总结模板": "Choose an update template.",
  "关注方向最多 3000 个字符": "The focus cannot exceed 3,000 characters.",
  "请复制预设模板后编辑": "Copy a preset before editing.",
  "请选择模板类型": "Select a template type.",
  "正在使用的模板不能更改类型": "The type of a template in use cannot be changed.",
  "模板名称须为 1 至 100 个字符": "Enter a template name of 1–100 characters.",
  "总结指令须为 1 至 12000 个字符": "Enter instructions of 1–12,000 characters.",
  "模板用途须为 1 至 500 个字符": "Describe the purpose in 1–500 characters.",
  "此模板正在生成简报，请稍后再试": "This template is generating a briefing. Try again when it finishes.",
  "追踪任务不可用": "Tracking is unavailable.",
  "请先完成或停止本轮生成": "Finish or stop the current run first.",
  "所选增量版本不可用": "The selected update is unavailable.",
  "找不到当日材料快照，无法重新生成": "The original materials for this day are unavailable, so the update cannot be regenerated.",
  "地点": "Locations",
  "采集范围": "Coverage",
  "每个项目最多添加 40 个自定义 RSS 和 40 个自定义网站": "Each project supports up to 40 custom RSS feeds and 40 custom websites.",
  "英国": "United Kingdom",
  "美国": "United States",
  "德国": "Germany",
  "法国": "France",
  "卡塔尔": "Qatar",
  "澳大利亚": "Australia",
  "新加坡": "Singapore",
  "日本": "Japan",
  "加拿大": "Canada",
  "爱尔兰": "Ireland",
  "印度": "India",
  "非洲": "Africa",
  "比利时": "Belgium",
  "网站": "Website",
  "正在提交…": "Submitting…",
  "请选择要重试的新闻": "Select stories to retry.",
  "请先添加并设置一个默认模型连接": "Set up a default model connection first.",
  "发布时间": "Published",
  "采集时间": "Collected",
  "未提供": "Not provided",
  "请选择项目": "Select a project",
  "请选择至少一个项目或全部项目": "Select at least one project or all projects.",
  "已中断": "Interrupted",
  "读取失败": "Fetch failed",
  "官网搜索与新闻索引": "Publisher sites and news indexes",
  "新闻索引": "News index",
  "请填写关键词或具体需求": "Enter keywords or a specific request.",
  "请先为项目添加采集渠道": "Add a source to this project first.",
  "请先编辑项目，填写关键词或具体需求": "Edit the project and enter keywords or a specific request first.",
  "请选择总结模板": "Select a briefing template.",
  "请选择材料范围": "Select a coverage period.",
  "项目不存在": "Project not found.",
  "不能修改已选报道": "The selected stories cannot be changed.",
  "简报正在生成，请稍后再试": "This briefing is being generated. Try again when it is ready.",
  "请选择关联项目中的新闻": "Select stories from a linked project.",
  "新闻归属已变化，请重新确认删除范围": "Story membership changed. Reopen the dialog to confirm the selection.",
  "复核正文线索": "Checking full-text evidence",
  "关键线索经正文复核确认": "Confirmed by full-text evidence",
  "正文未证实与关注需求相关": "The article did not establish relevance to the project",
  "未返回可核验的本篇正文段落": "No verifiable passage returned for this article",
  "正文缺少可核验的段落": "No verifiable passages in the article",
  "正文未识别为英文": "Article text was not identified as English",
  "标题与摘要": "Headline and snippet",
  "标题和摘要缺少相关线索": "No relevant clues in the headline or snippet",
  "标题和摘要未通过相关性审核": "Headline and snippet failed relevance review",
  "标题与摘要经 JEV 确认": "Headline and snippet verified by JEV",
  "标题与摘要筛选": "Screening headlines and snippets",
  "标题明确匹配关注对象": "Direct headline match",
  "已删除": "Deleted",
  "该报道已从收件箱删除": "This story was deleted from the inbox.",
  "项目已删除": "Project deleted",
  "关联项目已删除": "Linked project deleted",
  "正文下载失败": "Full text unavailable",
  "移出收件箱": "Remove from inbox",
  "报道状态已变化，请刷新后重试": "Story status changed. Refresh and try again.",
  "该报道已移出收件箱并设为自动过滤": "This story was removed and its link is excluded.",
  "继续生成": "Resume",
  "已停止": "Stopped",
  "本轮生成已停止": "Generation stopped for this run.",
  "版本不可用": "Edition unavailable",
  "所选版本不可用，请选择其他版本。": "This edition is unavailable. Choose another edition.",
  "简报状态已变化，请刷新后重试": "The briefing status changed. Refresh and try again.",
  "请先继续或停止当前简报": "Resume or stop this briefing first.",
  "优化检索词": "Refining search queries",
  "标题筛选": "Screening headlines",
  "缺少有效标题": "No usable headline",
  "标题匹配": "Headline matches",
  "核对事件地点": "Verifying event location",
  "简报名称": "Briefing name",
  "简报名称须为 1 至 150 个字符": "Enter a briefing name between 1 and 150 characters.",
  "正在补全正文": "Fetching full text",
  "候选": "Candidates",
  "新增": "New",
  "更新": "Updated",
  "过滤": "Filtered",
  "失败": "Failed",
  "正在查找候选报道": "Finding candidate stories",
  "定时采集": "Scheduled collection",
  "等待采集": "Queued for collection",
  "重试": "Retry",
  "模型响应超时，简报生成中断。": "The model timed out while generating this briefing.",
  "核对引用时模型响应超时": "The model timed out while checking citations.",
  "整理报道时模型响应超时": "The model timed out while reviewing stories.",
  "汇总简报时模型响应超时": "The model timed out while compiling the briefing.",
  "预设模板": "Preset templates",
  "预设模板不能删除": "Preset templates cannot be deleted",
  "专题总结": "Topic summary",
  "事件时间线": "Event timeline",
  "多方对照": "Perspectives",
  "所选报道暂无可整理的正文": "The selected stories have no text to review.",
  "正在核对简报引用": "Checking briefing citations",
  "正在核对采集摘要与原文证据": "Checking saved summaries against source passages",
  "正在搜索原文": "Searching sources",
  "正在检索相关报道": "Finding relevant reporting",
  "正在撰写回答": "Writing answer",
  "返回进行中的对话": "Return to active chat",
  "报道已移除": "Story removed",
  "小时": "h",
  "分钟": "min",
  "RSS 摘要初筛": "Screening RSS summaries",
  "等待续筛": "Queued for screening",
  "暂无进行中的任务": "No active tasks",
  "采集进行中": "Collection in progress",
  "采集候选报道": "Gathering stories",
  "模型设置": "Model settings",
  "复核报道": "Reviewing story",
  "规划项目检索": "Planning project searches",
  "生成摘要": "Summarizing story",
  "生成摘要中": "Generating summary",
  "摘要生成失败": "Summary failed",
  "解析项目需求": "Interpreting project focus",
  "规划资料检索": "Finding relevant passages",
  "回答问题": "Answering a question",
  "部分所选报道无法读取，请返回收件箱确认选材": "Some selected stories are unavailable. Review your selection in the inbox.",
  "材料范围": "Coverage",
  "当天": "Today",
  "频率": "Frequency",
  "每天": "Daily",
  "简报任务": "Briefing tasks",
  "已选报道": "Selected stories",
  "所选范围内没有可总结的新闻": "No stories in this scope yet.",
  "上次生成已中断，可以继续生成": "Generation was interrupted. Generate again to resume.",
  "重新检测": "Detect again",
  "正在验证连接…": "Verifying connection…",
  "正在检测模型…": "Detecting models…",
  "请选择模型": "Select a model",
  "请在模型连接中检查 API Key": "Check the API key in the model connection.",
  "无法读取模型列表，请检查接口地址后重新检测": "Model list unavailable. Check the API URL and try again.",
  "无法连接服务，请检查地址和服务状态": "Service unreachable. Check the address and service status.",
  "JEV 模型未加载": "The JEV model is not loaded.",
  "找不到 JEV 筛选接口，请检查服务地址": "JEV screening endpoint not found. Check the service address.",
  "正在检查…": "Checking…",
  "译文": "Translation",
  "时间线": "Timeline",
  "正在处理…": "Working…",
  "调整项目规则": "Review project rule",
  "连接失败": "Connection failed",
  "命名": "Name",
  "自定义": "Custom",
  "正在验证来源…": "Checking sources…",
  "报道时间": "Publication window",
  "自动": "Automatic",
  "请填写项目名称": "Enter a project name.",
  "关键词或具体需求": "Keywords or specific requirements",
  "下次采集": "Next collection",
  "等待调度": "Awaiting scheduling",
  "天": "Days",
  "按小时采集须为 1 至 720 个整小时": "Use a whole number of hours from 1 to 720.",
  "按天采集须为 1 至 30 个整天": "Use a whole number of days from 1 to 30.",
  "采集间隔须为 1 至 43200 分钟": "Use a whole number of minutes from 1 to 43,200.",
  "主题": "Topics",
  "项目": "Projects",
  "全部项目": "All projects",
  "编辑项目": "Edit project",
  "报道": "Stories",
  "关注主题": "Topics",
  "关键词": "Keywords",
  "采集渠道": "Channels",
  "全球": "Worldwide",
  "需求": "Focus",
  "渠道": "Channels",
  "运行": "Schedule",
  "指定网站": "Websites",
  "项目名称": "Project name",
  "项目采集": "Project collection",
  "请至少选择一种采集渠道": "Choose at least one channel",
  "请选择关注主题，或填写关键词、需求或地区": "Choose a topic or enter keywords, a brief or a region",
  "未配置": "Not configured",
  "正在检索": "Searching",
  "简报": "Briefing",
  "正在检索新闻…": "Searching stories…",
  "智能订阅": "Smart subscriptions",
  "采集中": "Collecting",
  "等待下次采集": "Scheduled",
  "Jev 模型名称": "Jev model name",
  "连接中断，正在恢复流式输出…": "Connection interrupted. Reconnecting…",
  "正在整合分析结果…": "Combining the analysis…",
  "正在生成，完成后自动保存": "Generating. The finished result is saved automatically.",
  "正在加载": "Loading",
  "从地点，读懂正在发生的新闻。": "Read the world through its stories.",
  "今天": "Today",
  "今日概览": "Today’s edition",
  "正在连接新闻与地点…": "Connecting stories and places…",
  "已更新": "Updated",
  "采集间隔": "Collection interval",
  "今日": "Today",
  "收件箱": "Inbox",
  "收藏": "Saved",
  "来源": "Sources",
  "每日总结": "Daily brief",
  "新闻来源": "News sources",
  "设置": "Settings",
  "连接本地模型": "Connect a local model",
  "全部新闻": "All news",
  "尚未采集": "Not collected yet",
  "采集失败": "Collection failed",
  "合并分析结果": "Combining analysis",
  "准备材料": "Preparing sources",
  "已完成": "Completed",
  "生成失败": "Generation failed",
  "重新生成": "Regenerate",
  "正在生成": "Generating",
  "报告日期": "Report date",
  "总结模板": "Summary template",
  "标准晨报": "Daily briefing",
  "等待生成": "Ready to generate",
  "连接模型": "Connect a model",
  "全部": "All",
  "未读": "Unread",
  "已读": "Read",
  "检索标题和新闻正文": "Search titles and full text",
  "至": "to",
  "正在检索本地资料…": "Searching local sources…",
  "已暂停": "Paused",
  "中文": "Chinese",
  "官网": "Website",
  "官网入口": "Publisher website",
  "订阅": "Subscribe",
  "篇新闻": "stories",
  "综合": "General",
  "采集": "collected",
  "模型连接": "Model connections",
  "时区": "Time zone",
  "默认模型": "Default model",
  "已配置": "Configured",
  "网页": "Web page",
  "文件": "File",
  "本地文件": "Local file",
  "标签": "Tags",
  "取消": "Cancel",
  "连接名称": "Connection name",
  "API 根地址": "API base URL",
  "模型名称": "Model name",
  "最大输出 tokens": "Maximum output tokens",
  "模板名称": "Template name",
  "阅读模式": "Reading mode",
  "原文": "Original",
  "摘要": "Summary",
  "大白话讲": "Plain language",
  "翻译全文": "Full translation",
  "翻译概览": "Translated overview",
  "正在读取原网页正文": "Loading the original article",
  "原始网址": "Original URL",
  "正在检索证据并等待模型回答…": "Finding evidence and waiting for the model…",
  "停止": "Stop",
  "检索": "Search",
  "继续": "Continue",
  "下一步": "Next",
  "正在接入…": "Connecting…",
  "正在更新来源…": "Refreshing sources…",
  "正在采集…": "Collecting…",
  "正在读取模型列表…": "Loading models…",
  "正在测试连接…": "Testing connection…",
  "请求失败": "Request failed",
  "本次查询已停止。": "Query stopped.",
  "尚未连接模型": "No model connected",
  "默认": "Default",
  "每日重点简报": "Daily briefing",
};
const messagePatterns = [
 [/^(\d+) 个文件$/,(_,n)=>n+(n==='1'?' file':' files')],
 [/^正在筛选关注方向 (\d+) \/ (\d+)$/,'Filtering stories by focus · $1 / $2'],
 [/^正在比对历史事实 (\d+) \/ (\d+)$/,'Comparing with previous reports · $1 / $2'],
 [/^(\d+) 篇新增新闻$/,(_,n)=>n+(n==='1'?' new story':' new stories')],
 [/^1 个来源$/,'1 source'],
 [/^新闻采集失败，请先重试项目采集 · (.+)$/,'Collection failed. Retry collection for $1 first.'],
 [/^删除第 (\d+) 版$/,'Delete edition $1'],
 [/^已选 (\d+) 个项目$/,(_,n)=>n+' projects selected'],
 [/^(\d+) 篇无定位$/,(_,n)=>n+(n==='1'?' unlocated story':' unlocated stories')],
 [/^重试 (\d+) 篇$/,(_,n)=>'Retry '+n+(n==='1'?' story':' stories')],
 [/^已提交重试 (\d+) 篇$/,(_,n)=>n+(n==='1'?' story':' stories')+' submitted for retry'],
 [/^将删除 (\d+) 篇新闻$/,(_,n)=>n+(n==='1'?' story':' stories')+' will be deleted'],
 [/^含 (\d+) 篇收藏$/,(_,n)=>'Including '+n+' saved'],
 [/^(项目|简报)已删除，已删除 (\d+) 篇新闻$/,(_,kind,n)=>(kind==='项目'?'Project':'Briefing')+' deleted · '+n+(n==='1'?' story':' stories')+' removed'],
 [/^(?:(\d+) \/ )?(\d+) 篇( ›)?$/,(_,n,total,arrow)=>(n?n+' / ':'')+total+(total==='1'?' story':' stories')+(arrow||'')],
 [/^模型 HTTP (401|403) · 请在模型连接中检查 API Key 和模型访问权限$/,'Model HTTP $1 · Check the API key and model access in model connections.'],
 [/^已整理 (\d+) \/ (\d+) 篇报道$/,(_,n,total)=>`Reviewed ${n} of ${total} ${total==='1'?'story':'stories'}`],
 [/^已整理 (\d+) 篇报道，正在汇总简报$/,(_,n)=>`Reviewed ${n} ${n==='1'?'story':'stories'} · Writing briefing`],
 [/^整理报道失败（(\d+) \/ (\d+) 篇）：(.+)$/,(_,n,total,reason)=>`Story review stopped (${n} of ${total} reviewed): ${messages[reason]||reason}`],
 [/^汇总简报失败：(.+)$/,(_,reason)=>'Could not finish the briefing: '+(messages[reason]||reason)],
 [/^已找到 (\d+) 段材料$/,(_,n)=>n==='1'?'Found 1 passage':'Found '+n+' passages'],
 [/^(\d+) 个匹配片段$/, '$1 matching passages'],
 [/^筛选新闻 (\d+)\/(\d+)$/, 'Filtering stories $1/$2'],
 [/^更新 (\d+)$/, 'Updated $1'],
 [/^新增 (\d+)$/, 'New $1'],
 [/^过滤 (\d+)$/, 'Filtered $1'],
 [/^候选 (\d+)$/, 'Candidates $1'],
 [/^未变化 (\d+)$/, 'Unchanged $1'],
 [/^失败 (\d+)$/, 'Failed $1'],
 [/^(\d+) 篇已定位$/, (_,n)=>n+(n==='1'?' located story':' located stories')],
 [/^(\d+) 篇新闻 · (\d+) 篇已定位$/, '$1 stories · $2 located'],
 [/^阅读材料 (\d+)\/(\d+) 段组$/, 'Reading section $1 of $2'],
 [/^翻译原文 (\d+)\/(\d+) 段组$/, 'Translating section $1 of $2'],
 [/^(.*)；查看引用 (\d+)$/, '$1; View citation $2'],
 [/^(\d{4} \/ \d{2} \/ \d{2}) · 星期([一二三四五六日天])$/,(_,date,day)=>date+' · '+({'一':'Monday','二':'Tuesday','三':'Wednesday','四':'Thursday','五':'Friday','六':'Saturday','日':'Sunday','天':'Sunday'}[day])],
 [/^第 (\d+) 页 · 段落 (.+) · 点击定位原文 ↗$/, 'Page $1 · Paragraph $2 · Open source passage ↗'],
 [/^正在处理第 (\d+) \/ (\d+) 批新闻$/, 'Processing batch $1 of $2'],
 [/^正在合并第 (\d+) 轮 (\d+)\/(\d+) 组$/, 'Merging round $1, group $2 of $3'],
 [/^生成未完成：(.+)$/, 'Generation incomplete: $1'],
 [/^定时总结尚未完成：(.+)$/, 'Scheduled edition incomplete: $1'],
 [/^连接失败：(.+)$/, 'Connection failed: $1'],
 [/^查询未完成：(.+)$/, 'Query incomplete: $1'],
 [/^段落 (p\d+)$/, 'Paragraph $1'],
 [/^每日整理 (.+)$/, 'Daily edition at $1'],
 [/^选择 (.+)$/, 'Select $1'],
 [/^更新 (.+)$/, 'Refresh $1'],
 [/^暂停 (.+)$/, 'Pause $1'],
 [/^恢复 (.+)$/, 'Resume $1'],
 [/^编辑 (.+)$/, 'Edit $1'],
 [/^(.+) 采集$/, '$1 collected'],
 [/^(.+) 更新$/, 'Updated $1'],
 [/^(.+) · 点击下划线核对原文$/, '$1 · Click underlined text to verify the source'],
 [/^引用 (\d+)$/, 'Citation $1'],
 [/^段落 (.+) · 点击定位原文 ↗$/, 'Paragraph $1 · Open source passage ↗'],
 [/^第 (\d+) 页 · $/, 'Page $1 · '],
 [/^(\d{4} \/ \d{2} \/ \d{2}) · 星期五$/, '$1 · Friday'],
 [/^(\d+) 篇新闻$/, '$1 stories'],
 [/^(\d+) 个来源$/, '$1 sources'],
 [/^已选择 (\d+) 篇新闻$/, '$1 stories selected'],
 [/^指定的 (\d+) 篇新闻$/, '$1 selected stories'],
 [/^每 (\d+) 分钟采集$/, 'Collect every $1 minutes'],
 [/^每天 (.+) 自动开始$/, 'Starts daily at $1'],
 [/^生成于 (.+)$/, 'Generated $1'],
 [/^发布于 (.+)$/, 'Published $1'],
 [/^采集于 (.+)$/, 'Collected $1'],
 [/^存档 (.+)$/, 'Archive $1'],
 [/^今天 · (.+)$/, 'Today · $1'],
 [/^新增 (\d+) 篇新闻$/, '$1 new stories'],
 [/^发现 (\d+) 个模型，可在模型名称框选择。$/, '$1 models found. Choose one in the model field.'],
 [/^生成(摘要|大白话讲|翻译全文|翻译概览|5Ws)$/,(_,mode)=>'Generate '+(messages[mode]||mode)],
 [/^原始文件：(.+)$/, 'Original file: $1'],
 [/^原始 PDF · 第 (\d+) 页$/, 'Original PDF · Page $1'],
 [/^复制段落 (.+) 的引用$/, 'Copy link to paragraph $1']];

export function translateUI(value){
 if(typeof value!=='string'||!han.test(value))return value;
 const key=value.trim();
 let translated=messages[key];
 if(!translated){
  for(const [pattern,replacement] of messagePatterns){
   if(!pattern.test(key))continue;
   translated=key.replace(pattern,replacement);
   break;
  }
 }
 return translated?value.replace(key,()=>translated):value;
}

export const storyCount=(n,kind='')=>`${n}${kind?' '+kind:''} ${n===1?'story':'stories'}`;

// Old feeds keep their original name as the filter key. Only normalize the label.
const publishers = new Map([
 ['卫报','The Guardian'], ['美国公共广播','NPR'], ['德国之声','DW'],
 ['ABC 澳大利亚广播公司','ABC Australia'], ['法兰西24','France 24'], ['半岛电视台','Al Jazeera'], ['澳大利亚广播公司','ABC Australia'],
 ['亚洲新闻台','CNA'], ['日本时报','The Japan Times'], ['独立报','The Independent'],
 ['欧洲新闻台','Euronews'], ['纽约时报','The New York Times'], ['世界报','Le Monde'],
 ['华盛顿邮报','The Washington Post'], ['金融时报','Financial Times'],
 ['联合国新闻','UN News'], ['路透社','Reuters'], ['美联社','AP News'],
 ['英国广播公司','BBC News'], ['法广','RFI'], ['新华社','Xinhua'],
 ['产品使用示例','Newstrack demo'], ['本地文件','Local file'], ['手动导入','Manual import'], ['手动添加','Manually added']
]);
// Some older projects were created automatically from a bilingual publisher name.
for(const [alias,name] of [...publishers]){
 if(han.test(alias)&&!/[A-Za-z]/.test(alias))publishers.set(name+' '+alias,name);
}
export function projectLabel(project){
 const name=project?.name||'';
 return project?.legacy&&publishers.has(name)?publishers.get(name):name;
}
export function sourceLabel(value, url){
 const name=String(value??'').trim();
 if(!name||!han.test(name))return name;
 if(publishers.has(name))return publishers.get(name);
 const latin=name.replace(/\p{Script=Han}+[0-9]*/gu,' ')
  .replace(/[（(【\[]\s*[）)】\]]/gu,' ').replace(/[，。、：；「」]/gu,' ')
  .replace(/^[\s·/|–—:-]+|[\s·/|–—:-]+$/gu,'').replace(/\s+/g,' ');
 if(/[a-z]/i.test(latin))return latin;
 try{return new URL(url).hostname.replace(/^www\./,'')||'Source';}catch{return 'Source';}
}

export function initLanguage(){
 document.documentElement.lang='en';
 document.title='Newstrack';
}
export function localize(root=document.body){
 for(const el of root.querySelectorAll('[placeholder],[aria-label],[title],optgroup[label]')){
  if(el.closest('[data-content]')&&!el.hasAttribute('data-ui'))continue;
  for(const name of ['placeholder','aria-label','title','label']){
   const text=el.getAttribute(name);
   const label=translateUI(text);
   if(label!==text)el.setAttribute(name,label);
  }
 }
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let node;
 while(node=walker.nextNode()){
  if(!han.test(node.nodeValue))continue;
  const parent=node.parentElement;
  if(!parent||parent.closest('textarea,script,style'))continue;
  const boundary=parent.closest('[data-ui],[data-content],.quote-text,.evidence-mark>span:first-child');
  if(boundary&&!boundary.hasAttribute('data-ui'))continue;
  const text=translateUI(node.nodeValue);
  if(node.nodeValue!==text)node.nodeValue=text;
 }
}



// Legacy API responses and saved run histories share these service messages.
const serviceMessages = {
  // Model connections and responses
  '模型':'Model',
  '请选择模型类型':'Choose a model type.',
  '接口地址需为不含鉴权参数的 HTTP(S) 地址':'Enter an HTTP or HTTPS URL without credentials, query parameters or fragments.',
  '模型接口需为 HTTP(S) 地址':'Enter an HTTP or HTTPS URL for the model.',
  '请先在模型设置中填写接口地址和模型名称':'Enter the API address and model name in Settings first.',
  '无法连接模型服务，请确认模型已加载且 API 地址可达':'Could not connect to the model service. Check that the model is loaded and the API is reachable.',
  '模型服务拦截了本次回答，请调整问题或检查服务策略':'The model service blocked the response. Rephrase the question or check the service policy.',
  '模型服务截断了回答。当前使用服务默认长度，请检查模型服务的输出限制和上下文窗口':'The service cut the response short. Check its default output limit and context window.',
  '模型返回了工具调用而非回答正文，请使用普通对话模式重试':'The model returned a tool call. Try again in regular chat mode.',
  '模型服务返回了空回答，请检查模型是否已加载并重试':'The model returned an empty response. Check that it is loaded and try again.',
  '模型接口没有返回 choices 对话结果，请检查接口地址和响应格式':'The model response is missing choices. Check the API address and response format.',
  '模型未能生成完整回答，请检查模型服务的输出与思考设置后重试':'The response is incomplete. Check the output and reasoning settings and try again.',
  '服务未返回有效的错误信息':'The service did not return a valid error message.',
  '模型流式响应格式损坏，请重试或检查模型服务':'The response stream was invalid. Try again or check the model service.',
  '模型连接提前结束，未收到完整回答，请重试':'The connection closed before the model finished answering. Try again.',
  '模型接口未返回 JSON 或完整对话数据，请检查 API 根地址是否正确':'The model returned invalid or incomplete data. Check the API base URL.',
  '模型响应超过大小限制，请减少输出长度':'The response was too large. Reduce the output length.',
  '模型服务返回重定向但没有目标地址，请检查 API 根地址':'The service redirected without a destination. Check the API base URL.',
  '模型 API 返回了要求改用 GET 的 303 重定向，请填写最终的 API 根地址':'The model API returned an HTTP 303 redirect requiring GET. Enter the final API base URL.',
  '模型服务重定向到其他服务器，已停止转发密钥；请检查 API 根地址':'The service redirected to another server. Newstrack stopped forwarding the key. Check the API base URL.',
  '模型 API 重定向过多，请填写最终的 API 根地址':'Too many redirects. Enter the final API base URL.',
  '服务响应超过大小限制':'The service response exceeded the size limit.',
  '服务未返回有效 JSON，请检查接口地址与协议':'The service returned invalid JSON. Check the API address and protocol.',
  '连接类型无效':'Invalid connection type.',
  '请填写 Jev 模型名称':'Enter the JEV model name.',
  'Jev 未返回 answers，请确认接口支持 System One 协议':'JEV returned no answers. Check that the endpoint supports System One.',
  'Jev 未返回有效的 Noul 数值':'JEV returned an invalid Noul score.',
  '请在模型连接中配置 Jev':'Set up the JEV connection in Settings.',
  '所选模型连接不存在，请重新选择':'The selected model connection is unavailable. Choose another connection.',
  '请填写连接名称和模型名称':'Enter the connection name and model name.',
  'LLM 连接已配置，请编辑现有连接':'An LLM is already configured. Edit the existing connection.',
  '模型连接不存在':'Model connection not found.',
  '请先连接本地模型，再开始研究':'Connect a local model before starting your research.',

  // Storage, requests and imported files
  '无效的储存操作':'Invalid storage action.',
  '存储位置配置无效':'Invalid storage location settings.',
  '接口不存在':'API endpoint not found.',
  '请使用 POST':'Use POST for this request.',
  '文件或请求超过大小限制':'The file or request exceeded the size limit.',
  'JSON 请求无效':'Invalid JSON request.',
  '页面不存在':'Page not found.',
  '请求超时，请检查来源或模型服务':'The request timed out. Check the source or model service.',
  '支持 TXT、Markdown、CSV、JSON 和文字型 PDF':'Import TXT, Markdown, CSV, JSON or a text-based PDF.',
  '文件需为 1 字节至 8 MB':'Choose a file between 1 byte and 8 MB.',
  '请选择不超过 8 MB 的文件':'Choose a file no larger than 8 MB.',
  'PDF 最多支持 300 页':'PDF files may contain up to 300 pages.',
  '原文件不存在':'Original file not found.',
  '图片不存在':'Image not found.',
  '来源未返回支持的图片':'The source did not return a supported image.',
  '图片无效或超过 8 MB':'The image is invalid or larger than 8 MB.',
  '未能提取正文，请导入包含文字的文件':'Could not extract text. Import a file that contains text.',

  // Sources and article retrieval
  '新闻不存在':'Story not found.',
  '原始网址未返回可读取的网页正文':'The original URL did not return readable text.',
  '原网页没有可提取的正文':'The original page has no extractable text.',
  '未能从原网页获取更多正文':'No additional text was available from the original page.',
  '原文需要订阅或登录，无法直接读取':'The original article requires a subscription or sign-in.',
  '未能读取原文正文':'Could not retrieve the full text.',
  '无法确认原文发布时间':'Could not verify the publication date.',
  '未能读取来源列表':'Could not load the source list.',
  '无法确认来源列表的下一页':'Could not identify the next page of results.',
  '来源条目地址无效':'The source returned an invalid item URL.',
  '来源重复返回同一页':'The source returned the same page twice.',
  '来源分页地址超出网站范围':'The next page is outside the source website.',
  '请选择正文获取失败的报道':'Select a story whose full text could not be retrieved.',
  '请选择要删除的新闻':'Select the stories to delete.',
  '来源不存在':'Source not found.',
  '请在智能订阅中管理此来源':'Manage this source in its project.',
  '该来源正在采集，请完成后再删除':'Wait for collection to finish before deleting this source.',
  '不支持的来源类型':'Unsupported source type.',
  '来源地址无效':'Invalid source URL.',
  '该来源正在采集':'Collection is already in progress for this source.',
  '无法识别 RSS / Atom 订阅':'Unrecognized RSS or Atom feed.',
  '网页来源需为 HTML 页面，文件请使用导入':'Website sources must be HTML pages. Use Import for files.',
  '网页正文无法提取，请尝试导入文本':'Could not extract the page text. Try importing it instead.',
  '请使用公开网站的标准 HTTP(S) 地址':'Enter a public HTTP or HTTPS URL.',
  '新闻来源只支持公开网站，不能读取内网地址':'News sources must be public websites. Private network addresses are unavailable.',
  '来源超过 8 MB 限制':'The source exceeded the 8 MB limit.',
  '来源重定向次数过多':'The source redirected too many times.',
  '超时':'Timed out',
  '原来源迁移':'Imported source',
  'RSS 条目没有可核验的原文':'The feed item has no verifiable original text.',
  '媒体索引检索超时':'The publisher index search timed out.',
  '媒体公开索引':'Public publisher index',
  '媒体定向搜索':'Targeted publisher search',
  '无法确认部分报道的原文地址':'Could not verify the original URLs for some stories.',
  '无法确认部分报道的原文地址。':'Could not verify the original URLs for some stories.',
  '此来源仅提供官网入口，没有可直接订阅的 RSS':'This publisher offers a website only. No RSS feed is available.',
  '结果超出指定来源范围':'This result is outside the selected sources.',
  '原文跳转到指定来源范围之外':'The original article redirected outside the selected sources.',
  '原文需要登录或订阅':'The original article requires sign-in or a subscription.',
  '该来源未返回支持的新闻正文':'The source did not return readable article text.',
  '原文未包含可引用正文':'The article has no text to cite.',
  '原文超过本版单条核验上限（45000 字符），未入箱':'This article exceeded the 45,000-character review limit and was skipped.',
  '未命名新闻':'Untitled story',
  'RSS 条目':'RSS item',

  // Projects, collection and screening
  '请至少选择一个有效项目':'Select at least one valid project.',
  '请先创建项目':'Create a project first.',
  '请至少选择一篇新闻':'Select at least one story.',
  '一次最多指定 200 篇新闻，可改为查询全部资料':'Select up to 200 stories at once or search the whole library.',
  '搜索域名规则无效':'Invalid domain filter.',
  '模型未返回有效的任务数据，请检查所选 LLM 并重试':'The task data is invalid. Check the selected LLM and try again.',
  '无法从 Prompt 确定检索目标，请补充要关注的对象':'Specify what you want to follow in the prompt.',
  '无法识别执行频率，请使用“每 20 分钟”或“每天 08:00”等时间描述':'Enter a frequency such as “every 20 minutes” or “daily at 08:00”.',
  '采集间隔支持 1 分钟至 30 天':'Choose a collection interval between 1 minute and 30 days.',
  '定时采集时间无效':'Invalid collection time.',
  '采集星期规则无效':'Invalid day of the week for collection.',
  '无法识别分类规则，请在 Prompt 中明确标签及含义':'Describe the labels and their meanings in the prompt.',
  '模型没有提取筛选条件，请重试':'The model could not identify the filters. Try again.',
  '一次最多限定 20 个域名':'Specify up to 20 domains.',
  '一次最多指定 5 个直接来源地址':'Specify up to 5 direct source URLs.',
  '搜索时间范围支持 1 至 365 天':'Choose a search period between 1 and 365 days.',
  '无法计算下次采集时间':'Could not determine the next collection time.',
  '上次采集因服务退出而中断':'The service stopped during the last collection.',
  '上次采集中断':'The last collection was interrupted.',
  '智能订阅不存在':'Project not found.',
  '请设置项目渠道':'Select sources for this project.',
  '请先暂停正在执行的订阅，再修改 Prompt':'Pause collection before editing the prompt.',
  '上次采集正在停止，请稍后恢复':'The previous collection is stopping. Resume in a moment.',
  'LLM 未返回有效的匹配判定':'The LLM did not return a valid match decision.',
  '没有可核验的原文引用：引文须逐字匹配指定段落':'The quote must match the cited passage exactly.',
  'LLM 未提供摘要':'The LLM did not provide a summary.',
  '订阅已暂停，请先恢复':'Resume this project before collecting.',
  '已有两个智能订阅正在执行，请稍后再试':'Two projects are already collecting. Try again later.',
  '订阅已暂停或本次采集已停止':'The project is paused or collection has stopped.',
  '未配置可用渠道':'No available sources configured.',
  '读取原文':'Fetching full text',
  'Jev 初筛':'JEV screening',
  '报道超出所选时间范围':'The story falls outside the selected date range.',
  'Jev 相关性返回格式无效，未入箱':'JEV returned an invalid relevance score. This item was skipped.',
  'LLM 复核':'LLM review',
  '保存标题':'Saving headline',
  '来自所选渠道':'From a selected source',
  '来自所选渠道的新闻':'Stories from selected sources',
  '正文保存失败':'Could not save the full text.',
  '符合关注需求':'Matches your interests',
  '保存原文':'Saving original article',
  '原文版本相同但索引不一致，请稍后重试':'The index does not match the article version. Try again later.',
  '本次候选信息均未能完成核验':'None of the candidates could be verified.',
  '本次采集超时，可稍后重试':'Collection timed out. Try again later.',
  '请填写需求':'Enter what you want to follow.',
  '正文仅在人物行程背景中提及所关注的会议':'The meeting is mentioned only as background to a travel itinerary.',
  '标题和正文均明确匹配关注对象':'The headline and full text match your focus.',

  // Briefings, citations and research
  '日期格式应为 YYYY-MM-DD':'Use the date format YYYY-MM-DD.',
  '请选择有效的日期范围':'Select a valid date range.',
  '请选择时区':'Choose a time zone.',
  '请选择有效的生成时间':'Choose a valid generation time.',
  '无法计算下次生成时间':'Could not determine the next generation time.',
  '历史事实时间无效':'Invalid date for a previous fact.',
  '无效的总结类型':'Invalid briefing type.',
  '追踪未开启':'Tracking is off.',
  '请选择需要重新生成的增量版本':'Select the update to regenerate.',
  '请选择对应类型的总结模板':'Choose a template for this briefing type.',
  '模板不存在':'Template not found.',
  '模型输出了无效引用，已标记，请核对原文。':'Check the flagged citations against the original text.',
  '模型未提供可定位引用，此回答尚未核实。':'The answer is unverified because the model provided no traceable citations.',
  '简报断点与原文不一致':'Saved briefing progress does not match the original text.',
  '简报断点缺少原文':'Original text is missing from the saved briefing progress.',
  '报告不存在':'Briefing not found.',
  '分析任务不存在':'Analysis task not found.',
  '请输入研究问题':'Enter a research question.',
  '当前检索范围内没有找到支持该问题的材料。请调整时间、来源或关键词，或先添加新闻来源。':'No matching evidence found. Adjust the date range, sources or keywords, or add a news source.',
  '引用校对结果不是有效 JSON':'The citation check returned invalid JSON.',
  '缺少引用校对结果':'Citation check results are missing.',
  '[引用不可用]':'[Citation unavailable]',
  '引用校对行号或内容无效':'The citation check returned invalid line numbers or content.',
  '上次定时总结因服务退出而中断，将重新检查当天的报告':'The service stopped during the last scheduled briefing. Newstrack will check that day’s briefing again.',
  '请选择有效的每日总结时间':'Choose a valid daily briefing time.',
  '关注主题格式无效':'Invalid topic format.',
  '简报任务不存在':'Briefing task not found.',
  '多项目简报请使用简报任务':'Use a briefing task to include multiple projects.',
  '报告日期无效':'Invalid briefing date.',
  '资料快照时间无效':'Invalid snapshot time.',
  '这一天还没有可总结的新闻，请先采集或选择其他日期':'No stories for this date yet. Collect stories or select another date.',
  '该组事实笔记缺少有效原文引用，请重试':'These notes lack valid citations. Try again.',
  '正在撰写简报':'Writing briefing',
  '生成期间有报道已移除，请重新生成简报':'Some stories were removed during generation. Regenerate the briefing.',
  '没有可用于生成摘要的正文':'There is no article text to summarize.',
  '阅读模式不存在':'Reading mode unavailable.',
  '翻译原文':'Translating article',
  '阅读材料':'Reading sources',
  '所选报道已不可用':'The selected story is no longer available.',
  '追踪状态已变化，请刷新后重试':'The tracking status changed. Reload and try again.',
  '无效的简报操作':'Invalid briefing action.',
  '请在追踪任务中设置增量模板':'Choose an update template in the tracking settings.',
};

const messagePrefixes = {
  '汇总简报失败':'Could not finish the briefing',
  '生成未完成':'Generation incomplete',
  '定时总结尚未完成':'Scheduled edition incomplete',
  '连接失败':'Connection failed',
  '查询未完成':'Query incomplete',
  '来源列表未能全部读取':'Could not load all source pages',
  '模型拒绝回答':'The model declined the request',
  'LLM 复核':'LLM review',
};

// For service messages only. Never pass article text, user prompts or paths here.
export function uiMessage(value, fallback='Something went wrong. Please try again.') {
  const text = String(value?.message ?? value ?? '').trim().replaceAll('[密钥已隐藏]', '[Key hidden]');
  return serviceMessage(text, fallback, 0);
}

function serviceMessage(text, fallback, depth) {
  if (!han.test(text)) return text;
  if (Object.hasOwn(serviceMessages, text)) return serviceMessages[text];
  if (publishers.has(text)) return publishers.get(text);
  const translated = translateUI(text);
  if (!han.test(translated)) return translated;

  // Keep useful context when a job wraps an error from a model or source.
  const detail = (part, alternative=fallback) => depth < 5 ? serviceMessage(part.trim(), alternative, depth+1) : alternative;
  let match;
  if ((match = text.match(/^新闻采集失败，请先重试项目采集 · (.+)$/s))) return `Collection failed. Retry collection for ${match[1]} first.`;
  if ((match = text.match(/^整理报道失败（(\d+) \/ (\d+) 篇）：(.+)$/s))) {
    return `Story review stopped (${match[1]} of ${match[2]} reviewed) · ${detail(match[3])}`;
  }
  if ((match = text.match(/^(\d+) 条信息未能处理：(.+)$/s))) {
    return `Could not process ${match[1]} ${match[1]==='1'?'item':'items'} · ${detail(match[2])}`;
  }
  if ((match = text.match(/^([^：]+)：(.+)$/s)) && Object.hasOwn(messagePrefixes, match[1])) {
    const prefix = messagePrefixes[match[1]];
    const reason = detail(match[2], match[1]==='LLM 复核'?'Did not match the project criteria.':'');
    return reason ? prefix+' · '+reason : prefix;
  }
  if (text.includes(' · ')) {
    const parts = text.split(' · ').map(part=>detail(part));
    return parts.filter((part,i)=>part && part!==parts[i-1]).join(' · ') || fallback;
  }
  if ((match = text.match(/^L(\d+) 的引用缺失或超出本段范围$/))) return `The citation on line ${match[1]} is missing or out of range.`;
  if ((match = text.match(/^已核对引用 (\d+) \/ (\d+) 段$/))) return `Citation checks completed · ${match[1]} / ${match[2]}`;
  if ((match = text.match(/^原文日期 (\d{4}-\d{2}-\d{2}) 超出最近 (\d+) 天的采集范围$/))) {
    return `The publication date (${match[1]}) falls outside the last ${match[2]} ${match[2]==='1'?'day':'days'}.`;
  }
  if (/^JEV 初筛未通过：/i.test(text)) {
    const scores = text.match(/\d+\.\d+(?: ≤ 0\.20)?/g);
    return 'Did not pass JEV screening'+(scores?' · '+scores.join(', '):'');
  }
  if (/^JEV 摘要初筛：标题和 RSS 摘要明确指向其他主题/.test(text)) return 'JEV found that the headline and RSS summary cover another topic.';
  if (/^未满足项目规则：/.test(text)) return 'Did not match the project criteria.';
  if (/^标题未匹配关注需求|^标题缺少关注对象/.test(text)) return 'The headline did not match your focus.';
  if ((match = text.match(/^([\w.-]+) (超时|读取失败)$/))) return match[1]+' · '+detail(match[2]);
  if ((match = text.match(/^(.+)（近期读取失败，稍后重试）$/s))) return detail(match[1])+' Try again later.';

  if ((match = text.match(/^模型回答达到输出上限（(\d+) tokens）/))) {
    return `The response reached the ${match[1]}-token limit. Increase the maximum output tokens in Settings and try again.`;
  }
  if ((match = text.match(/^模型仅返回思考过程，未生成回答正文(?:，已达到 (\d+) tokens 输出上限)?/))) {
    const limit = match[1] ? ` The response reached the ${match[1]}-token limit.` : '';
    return `The model returned reasoning without an answer.${limit} Increase the output limit or turn off reasoning and try again.`;
  }
  if ((match = text.match(/^模型接口拒绝 POST 请求（HTTP 405(?:，允许 ([A-Z, ]+))?）/))) {
    const allowed = match[1] ? ` Allowed methods include ${match[1]}.` : '';
    return `The model API refused POST (HTTP 405).${allowed} Check the API route or proxy.`;
  }
  if ((match = text.match(/^模型 HTTP (\d{3})[：:]\s*(.+)$/s))) {
    return `Model HTTP ${match[1]} · ${detail(match[2],'The model request failed.')}`;
  }
  if ((match = text.match(/^(来源返回|服务返回|服务异常|接口返回) HTTP (\d{3})/))) {
    const response = (match[1]==='来源返回'?'Source':'Service')+' HTTP '+match[2];
    if (['401','403'].includes(match[2])) return response+' · Check the API key and access permissions.';
    if (match[2]==='429') return response+' · Try again later or check your quota.';
    return response;
  }
  const status = text.match(/HTTP\s+\d{3}\b/i);
  return status && fallback ? `${status[0]} · ${fallback}` : status?.[0] || fallback;
}
