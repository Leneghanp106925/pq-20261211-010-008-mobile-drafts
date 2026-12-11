export const districts = {harbor: '港湾片区', hill: '松岭片区'};
const text = (id, edition, lineage, district, start, end, title, paragraphs) =>
  ({id, edition, lineage, district, start, end, title, paragraphs});

const all = [
  text('notice', 1, 'library', 'harbor', 1, 12, '服务开放通告',
    ['自本期第1日起，港湾阅读点的周末晨间服务开放。', '临时闭馆以场地管理公告为准。']),
  text('notice', 2, 'library', 'harbor', 1, 12, '服务开放通告（更正版）',
    ['周末晨间服务调整为下午开放，晨间服务暂停。', '本次改动适用于本期第1日至第12日。']),
  text('digest', 1, 'library', 'harbor', 1, 12, '便民栏转述',
    ['便民栏据服务开放通告整理，阅读点周末晨间服务开放。']),
  text('rounds', 1, 'volunteer', 'harbor', 2, 10, '志愿者现场记录',
    ['站点巡查时，晨间开放门牌及服务台均正常。', '下午是否继续开放并不在此次记录内。']),
  text('room', 1, 'venue', 'harbor', 4, 9, '场地管理告示',
    ['因内部整理，本期第4日至第9日晨间暂停接待读者。']),
  text('hill', 1, 'venue', 'hill', 1, 12, '松岭服务点公告',
    ['松岭阅读点在周末晨间开放，周一暂停。']),
  text('old-log', 1, 'archive', 'harbor', 13, 18, '往期营业档案',
    ['新周期开启后，港湾阅读点周末常态开放。']),
  text('survey', 1, 'visitors', 'harbor', 1, 18, '合成来访汇总',
    ['咨询集中在周末出入和预约规则，本记录不确认实际开放。']),
];

export const documents = new Map(all.map(item => [item.id + ':' + item.edition, Object.freeze({
  ...item, paragraphs: Object.freeze(item.paragraphs),
})]));

export function sourceAt(id, edition) {
  return documents.get(id + ':' + edition);
}

export function inventory() {
  return [...documents.values()].map(({paragraphs, ...item}) => ({...item, paragraphCount: paragraphs.length}));
}
