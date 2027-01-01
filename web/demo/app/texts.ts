import type { Role } from '../../src/app/session';
import type { Locale } from '../../src/i18n/locale';

interface Texts {
  label: string; badge: string; project: string; notice: string; roles: Record<Role, string>; roleGroup: string;
  reset: string; resetDone: string; missing: string; about: string; facts: string[];
  title: string; lead: string; steps: string[]; stepsTitle: string; open: Record<Role, string>; source: string;
}
export const SOURCE_URL = 'https://github.com/GredesCerber/employee-feedback';

/** Тексты только для демо: в словари программы они не входят. */
export const texts: Record<Locale, Texts> = {
  ru: {
    label: 'Панель демо', project: 'Проект с хакатона', badge: 'Демо, данные вымышлены',
    notice: 'Это проект с хакатона, а не сайт какой-либо компании.',
    roleGroup: 'Роль в демо', roles: { employee: 'Сотрудник', manager: 'Руководитель', admin: 'Администратор' },
    reset: 'Сбросить данные', resetDone: 'Исходные данные возвращены.',
    missing: 'Подходящего сотрудника больше нет. Нажмите «Сбросить данные».',
    about: 'Что здесь ненастоящее',
    facts: [
      'Сервера нет: всё, что вы введёте, остаётся в этом браузере и никуда не отправляется.',
      'Вход заменён выбором роли. Пароли не проверяются и не сохраняются, созданный вами сотрудник войти не сможет.',
      'Подсказка категории, «Помощь ИИ» и краткая сводка работают по встроенным правилам. ИИ не вызывается.',
      'Перевод подготовлен заранее и только для готовых обращений. Ваш собственный текст не переводится.',
      'Вместо карты показана схема с несколькими городами.',
    ],
    title: 'Обратная связь сотрудников', lead: 'Сотрудники пишут о проблемах и идеях, руководитель отвечает, автор видит итог. Выберите, кем войти.',
    open: { employee: 'Подать обращение и следить за ответом', manager: 'Разобрать очередь и принять решение', admin: 'Посмотреть сводку и настроить людей' },
    stepsTitle: 'Полный путь за минуту',
    steps: ['Сотрудником подайте обращение.', 'Переключитесь на руководителя, возьмите его в работу и запишите решение.', 'Вернитесь к сотруднику и посмотрите итог.'],
    source: 'Код на GitHub',
  },
  en: {
    label: 'Demo panel', project: 'Hackathon project', badge: 'Demo, made-up data',
    notice: 'This is a hackathon project, not the website of any company.',
    roleGroup: 'Demo role', roles: { employee: 'Employee', manager: 'Manager', admin: 'Administrator' },
    reset: 'Reset data', resetDone: 'The original data is back.',
    missing: 'Nobody has this role any more. Press “Reset data”.',
    about: 'What is simulated',
    facts: [
      'There is no server: everything you type stays in this browser and is not sent anywhere.',
      'Sign-in is replaced by a choice of role. Passwords are neither checked nor stored, and a user you create cannot sign in.',
      'The category hint, AI help and the short digest follow built-in rules. No AI is called.',
      'Translations were prepared in advance, for the sample requests only. Your own text is not translated.',
      'A sketch with a few cities is shown instead of the map.',
    ],
    title: 'Employee feedback', lead: 'Employees report problems and ideas, a manager answers, the author sees the outcome. Choose who to be.',
    open: { employee: 'Submit a request and follow the answer', manager: 'Work through the queue and decide', admin: 'See the summary and manage people' },
    stepsTitle: 'The full path in a minute',
    steps: ['As an employee, submit a request.', 'Switch to the manager, take it into work and record a decision.', 'Go back to the employee and see the outcome.'],
    source: 'Code on GitHub',
  },
  kk: {
    label: 'Демо панелі', project: 'Хакатон жобасы', badge: 'Демо, деректер ойдан шығарылған',
    notice: 'Бұл хакатон жобасы, қандай да бір компанияның сайты емес.',
    roleGroup: 'Демодағы рөл', roles: { employee: 'Қызметкер', manager: 'Басшы', admin: 'Әкімші' },
    reset: 'Қалпына келтіру', resetDone: 'Бастапқы деректер қайтарылды.',
    missing: 'Бұл рөлде ешкім қалмады. «Қалпына келтіру» түймесін басыңыз.',
    about: 'Мұнда не шынайы емес',
    facts: [
      'Сервер жоқ: енгізгеніңіздің бәрі осы браузерде қалады, ешқайда жіберілмейді.',
      'Кіру орнына рөл таңдалады. Құпиясөздер тексерілмейді және сақталмайды, сіз қосқан қызметкер кіре алмайды.',
      'Санат кеңесі, «ЖИ көмегі» және қысқаша жиынтық кірістірілген ережелермен жұмыс істейді. ЖИ шақырылмайды.',
      'Аударма алдын ала және тек дайын өтініштерге жасалған. Өз мәтініңіз аударылмайды.',
      'Картаның орнына бірнеше қаласы бар сызба көрсетіледі.',
    ],
    title: 'Қызметкерлердің кері байланысы', lead: 'Қызметкерлер мәселелер мен идеяларды жазады, басшы жауап береді, автор нәтижесін көреді. Кім болып кіретініңізді таңдаңыз.',
    open: { employee: 'Өтініш беріп, жауабын бақылау', manager: 'Кезекті қарап, шешім қабылдау', admin: 'Жиынтықты көріп, адамдарды баптау' },
    stepsTitle: 'Толық жол бір минутта',
    steps: ['Қызметкер ретінде өтініш беріңіз.', 'Басшыға ауысып, өтінішті жұмысқа алыңыз да, шешімді жазыңыз.', 'Қызметкерге қайта оралып, нәтижесін көріңіз.'],
    source: 'GitHub-тағы код',
  },
};
