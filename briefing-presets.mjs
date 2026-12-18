// Keep both preview languages, but use the English outline for every briefing.
function preset({sections,sectionsEnglish,instructions,...info}){
  const outline=sectionsEnglish.split('|');
  const prompt=[
    instructions,
    'Write the entire briefing in English. Use these Markdown level-two headings in order. Omit sections that lack supporting evidence.',
    ...outline.map(section=>'## '+section)
  ].join('\n');
  return {...info,sections:sections.split('、'),sectionsEnglish:outline,prompt};
}

export const presets = [
  preset({
    id:'summary',kind:'full',recommendedDeltaId:'daily',name:'综合总结',english:'Overview',
    question:'了解事件背景、主要进展、各方回应及接下来的关键节点。',
    questionEnglish:'Understand what happened, the context, the responses and what comes next.',
    sections:'核心摘要、关键要点、事件背景、主要进展、关键人物与机构、各方回应、影响与意义、后续关注',
    sectionsEnglish:'Summary|Key facts|Background|Main developments|People and organizations|Responses|Impact|What to watch',
    instructions:'Open with one paragraph on what happened and where things stand. Highlight the three to five most important facts. Explain how the story began. Group developments by issue or event, identify the people and organizations involved, and describe their roles and public responses. Distinguish observed effects from potential effects supported by evidence. Close with unresolved questions and upcoming milestones.'
  }),
  preset({
    id:'timeline',kind:'full',recommendedDeltaId:'developments',name:'事件时间线',english:'Event timeline',
    question:'按实际发生时间还原事件经过，找出重要转折。',
    questionEnglish:'Follow events in chronological order and identify turning points.',
    sections:'事件概况、关键时间线、重大转折、关键人物与行为、当前状态、未来重要节点',
    sectionsEnglish:'Overview|Timeline|Turning points|People and actions|Current status|Upcoming milestones',
    instructions:'Order events by when they occurred, earliest first. Combine duplicate accounts. Use a timeline or Markdown table showing the date, event, participants, impact and source citations for each entry. Distinguish event dates from publication dates and projected dates. Attribute conflicting dates to their sources and mark unknown dates explicitly. Highlight actions that changed the course of events. Separate current conditions from future plans.'
  }),
  preset({
    id:'perspectives',kind:'full',recommendedDeltaId:'positions',name:'多方对照',english:'Perspectives',
    question:'对照各方在同一议题上的主张、依据和分歧。',
    questionEnglish:'Compare positions, evidence and disagreements on the same issue.',
    sections:'议题概述、已确认事实、各方立场、核心分歧、媒体报道差异、证据对照、待确认事项',
    sectionsEnglish:'Issues|Established facts|Positions|Disagreements|Differences in coverage|Evidence compared|Open questions',
    instructions:'Compare positions within each issue or event. Identify who said what, when and in what context. Distinguish statements by the parties from media interpretations. Separate agreed facts from points of dispute and explain the evidence and gaps for each position. Syndicated accounts of one source provide no independent corroboration. If only one view is documented, say so without inventing an opposing view.'
  }),
  preset({
    id:'factcheck',kind:'full',recommendedDeltaId:'verification',name:'事实核查',english:'Fact check',
    question:'核实具体说法，检查支持证据、反向证据和信息更正。',
    questionEnglish:'Check claims against supporting evidence, counterevidence and corrections.',
    sections:'核查概览、核心说法、已确认事实、支持证据、反向证据、信源分析、尚未证实事项、信息更正、待核查线索',
    sectionsEnglish:'Overview|Claims|Established facts|Supporting evidence|Counterevidence|Source analysis|Unverified claims|Corrections|Leads to check',
    instructions:'For each claim, give a verdict, the reasoning behind it and source citations. Use the verdicts confirmed, partially confirmed, disputed, unverified or disproved. Weigh direct evidence from original sources against counterevidence and trace which reports rely on the same source. State when evidence is insufficient for a firm verdict. Distinguish explicit corrections from unresolved disagreements.'
  }),
  preset({
    id:'default',kind:'full',recommendedDeltaId:'digest',name:'要闻速览',english:'News highlights',
    question:'快速浏览一批报道或多个项目中的重要新闻和关键数据。',
    questionEnglish:'Scan top stories and key figures from one or more projects.',
    sections:'核心概览、重点新闻、分类简讯、关键数据、值得深入阅读的报道',
    sectionsEnglish:'At a glance|Top stories|In brief|Key figures|Further reading',
    instructions:'Rank stories by importance. Give each a short headline and a one- or two-sentence summary. Cover a shared event once and name all related projects. Group short items by topic or use a separate level-two heading for each project, translating project names into English when needed. Give units and time periods for key figures. Recommend original articles for further reading with citations. Skip repetitive background and lengthy analysis.'
  }),
  preset({
    id:'daily',kind:'delta',name:'每日动态',english:'Daily update',
    question:'了解本期新增报道带来的事实、变化、补充与更正。',
    questionEnglish:'See what this period’s coverage adds, changes or corrects.',
    sections:'今日概览、今日重点、新增事实、事件新进展、补充信息、已有结论、信息更正、后续关注',
    sectionsEnglish:'Today at a glance|Top stories|New facts|Developments|Additional details|Previously reported|Corrections|What to watch',
    instructions:'Summarize relevant coverage collected during this period and highlight the main stories of the day. For each event, explain what happened and how it relates to the earlier record. Separate newly reported facts, changes in status, additional details, unchanged findings and corrections. Identify what still needs verification.'
  }),
  preset({
    id:'developments',kind:'delta',name:'事件进展',english:'Event progress',
    question:'追踪案件、谈判或政策变化，查看哪些问题有了进展。',
    questionEnglish:'Track how cases, negotiations or policies progressed and what remains open.',
    sections:'当前状态、进展对比、新增时间节点、已解决事项、仍未解决事项、已有信息、下一步节点',
    sectionsEnglish:'Current status|Progress compared|New milestones|Resolved issues|Open issues|Previously reported|Next steps',
    instructions:'Compare the previous and current status of each issue. Prefer a Markdown table with columns for the issue, earlier status, current status, type of change and source citations. Give actual dates for new events and highlight turning points. Distinguish resolved issues, open issues and items that simply received more coverage. Include expected dates for planned next steps when available.'
  }),
  preset({
    id:'positions',kind:'delta',name:'立场变化',english:'Shifts in positions',
    question:'对比同一主体前后的公开表态，识别立场变化与延续。',
    questionEnglish:'Compare the same party’s statements over time and separate shifts from continuity.',
    sections:'今日立场概览、新增参与方、立场变化、立场延续、新增分歧、共识变化、后续关注',
    sectionsEnglish:'Positions today|New participants|Changes in position|Continuity|New disagreements|Changes in consensus|What to watch',
    instructions:'For each issue, compare public statements by the same party across dates and settings. Quote or accurately paraphrase each statement and cite its source. Distinguish actual shifts in position from clarifications and differences in media wording. List new participants and parties with no earlier statement separately without guessing their prior views. Cite evidence that a consensus emerged, broadened or broke down.'
  }),
  preset({
    id:'verification',kind:'delta',name:'核查更新',english:'Fact-check update',
    question:'查看新证据如何支持、质疑或推翻过去的判断。',
    questionEnglish:'See how new evidence supports, challenges or overturns previous findings.',
    sections:'今日核查概览、新增证据、新得到证实的事项、被推翻的历史结论、矛盾信息、已有证据、待核查事项',
    sectionsEnglish:'Today’s findings|New evidence|Newly confirmed claims|Reversed findings|Conflicts|Earlier evidence|Pending checks',
    instructions:'Trace each claim from its first appearance through supporting evidence, disputes and any eventual confirmation or disproof. Report the earlier assessment, new or withdrawn evidence, source independence, current finding and leads still to check. Preserve uncertainty when evidence is insufficient. Conflicting reports alone do not disprove a claim.'
  }),
  preset({
    id:'digest',kind:'delta',name:'每日简讯',english:'Daily digest',
    question:'用简短条目浏览本期重点，兼顾已知信息和后续提醒。',
    questionEnglish:'Skim the latest coverage, familiar developments and upcoming events.',
    sections:'今日一句话、重点动态、其他简讯、已知信息回顾、重要提醒',
    sectionsEnglish:'In one sentence|Highlights|In brief|Previously reported|Reminders',
    instructions:'Sum up the most important change this period in one sentence. Group items by importance and combine reports on the same event in a single short entry. Cover all relevant material with minimal background. Say whether earlier findings have changed. Flag important corrections, deadlines and reminders.'
  })
];

export const noDevelopments = {
  '中文':'所选报道与上一期相同，暂无新进展。', English:'The selected coverage is unchanged since the previous edition. No new developments.',
  Français:'Les articles sélectionnés sont inchangés depuis l’édition précédente. Aucun fait nouveau.',
  Deutsch:'Die ausgewählten Berichte sind seit der letzten Ausgabe unverändert. Keine neuen Entwicklungen.',
  Español:'Las noticias seleccionadas no han cambiado desde la edición anterior. No hay novedades.',
  Italiano:'Le notizie selezionate sono invariate rispetto all’edizione precedente. Nessuna novità.',
  Português:'As notícias selecionadas não mudaram desde a edição anterior. Não há novidades.',
  Nederlands:'De geselecteerde berichten zijn ongewijzigd sinds de vorige editie. Geen nieuwe ontwikkelingen.'
};
