let officesData = {};
let recentSearches = [];
let conversationVersion = 0;
// What the bot said last (suggested questions / last answer), so short replies
// like "haa", "ok", "2" or "sidee?" are understood. Cleared on New Chat.
let chatContext = {};
let activeOffice = null;
let speechRecognition = null;

document.addEventListener("DOMContentLoaded", () => {
    fetchOffices();

    const sidebar = document.getElementById('sidebar');
    const sidebarToggle = document.getElementById('toggleSidebar');

    // Keep the navigation compact on phones so the page opens with room for content.
    if (sidebar && window.matchMedia('(max-width: 600px)').matches) {
        sidebar.classList.add('closed');
        if (sidebarToggle) {
            sidebarToggle.setAttribute('aria-expanded', 'false');
            sidebarToggle.setAttribute('aria-label', 'Show sidebar');
            sidebarToggle.setAttribute('title', 'Show sidebar');
        }
    }

    if (sidebarToggle && sidebar) {
        sidebarToggle.addEventListener('click', () => {
            const isClosed = sidebar.classList.toggle('closed');
            sidebarToggle.setAttribute('aria-expanded', String(!isClosed));
            sidebarToggle.setAttribute('aria-label', isClosed ? 'Show sidebar' : 'Hide sidebar');
            sidebarToggle.setAttribute('title', isClosed ? 'Show sidebar' : 'Hide sidebar');
        });
    }

    setupSettings();
    loadRecentHistory();

    const recentsToggle = document.getElementById('toggleRecentsBtn');
    const recentList = document.getElementById('recentList');
    const clearHistoryBtn = document.getElementById('clearHistoryBtn');
    if (recentsToggle && recentList) {
        recentsToggle.addEventListener('click', () => {
            const collapsed = recentList.classList.toggle('collapsed');
            if (clearHistoryBtn) clearHistoryBtn.hidden = collapsed;
            recentsToggle.setAttribute('aria-expanded', String(!collapsed));
            recentsToggle.setAttribute('aria-label', collapsed ? 'Expand recent conversations' : 'Collapse recent conversations');
            recentsToggle.setAttribute('title', collapsed ? 'Expand recent conversations' : 'Collapse recent conversations');
        });
    }

    const profileToggle = document.getElementById('profileToggle');
    const profileDropdown = document.getElementById('profileDropdown');
    if (profileToggle && profileDropdown) {
        profileToggle.addEventListener('click', event => {
            event.stopPropagation();
            const opening = profileDropdown.hidden;
            profileDropdown.hidden = !opening;
            profileToggle.setAttribute('aria-expanded', String(opening));
        });
        document.addEventListener('click', event => {
            if (!event.target.closest('.profile-menu')) {
                profileDropdown.hidden = true;
                profileToggle.setAttribute('aria-expanded', 'false');
            }
        });
    }

    setupPopupEvents('plusBtnCenter', 'officePopup');
    setupPopupEvents('plusBtnBottom', 'officePopup');
    setupVoiceInputButtons();
});

// Friendly robot face used as the assistant's avatar (white on the blue badge).
const BOT_AVATAR_SVG = `<svg class="bot-face" viewBox="0 0 40 40" aria-hidden="true" focusable="false">
    <line x1="20" y1="6.5" x2="20" y2="10.5" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/>
    <circle class="bot-antenna" cx="20" cy="5.2" r="2.6" fill="#67e8f9"/>
    <circle cx="19.2" cy="4.4" r="0.8" fill="#ffffff" opacity="0.9"/>
    <rect x="4.6" y="16.5" width="3.6" height="8" rx="1.8" fill="#67e8f9"/>
    <rect x="31.8" y="16.5" width="3.6" height="8" rx="1.8" fill="#67e8f9"/>
    <rect x="8" y="10.5" width="24" height="20" rx="8.5" fill="#ffffff"/>
    <path d="M8.6 24.5 Q20 32.5 31.4 24.5 L31.4 22.5 Q31.4 30.5 20 30.5 Q8.6 30.5 8.6 22.5 Z" fill="#dbeafe"/>
    <rect x="11" y="14" width="18" height="12.6" rx="5.8" fill="#0b2f63"/>
    <path d="M13.2 16.4 Q17 14.9 21.5 15.1" fill="none" stroke="#ffffff" stroke-width="1.1" stroke-linecap="round" opacity="0.22"/>
    <rect class="bot-eye" x="14.3" y="17.3" width="3.6" height="4.6" rx="1.8" fill="#67e8f9"/>
    <rect class="bot-eye" x="22.1" y="17.3" width="3.6" height="4.6" rx="1.8" fill="#67e8f9"/>
    <circle cx="15.5" cy="18.5" r="0.75" fill="#ffffff"/>
    <circle cx="23.3" cy="18.5" r="0.75" fill="#ffffff"/>
    <circle cx="13.2" cy="23.6" r="1.1" fill="#f9a8d4" opacity="0.75"/>
    <circle cx="26.8" cy="23.6" r="1.1" fill="#f9a8d4" opacity="0.75"/>
    <path d="M17.4 23.4 Q20 25.3 22.6 23.4" fill="none" stroke="#67e8f9" stroke-width="1.3" stroke-linecap="round"/>
</svg>`;

const uiTranslations = {
    en: {
        home: 'Home', information: 'Information', newChat: 'New Chat', recents: 'Recents',
        settings: 'Settings', theme: 'Theme', light: 'Light', dark: 'Dark',
        clearChat: 'Clear Chat / Reset Conversation', language: 'Language',
        fontSize: 'Font Size / Text Zoom', searchMenu: 'Search menu...',
        assistantLabel: 'YOUR UNIVERSITY ASSISTANT', homeHeading: 'What can I help you with today?',
        startConversation: 'Start a conversation', exploreCampus: 'EXPLORE YOUR CAMPUS',
        universityInfo: 'University Information', infoIntro: 'Quick guidance for common student-support topics.',
        chatWelcome: 'Ready when you are.', askAssistant: 'Ask CityCot AI...',
        writeMessage: 'Write your message...', chooseOffice: 'Choose Office:',
        noRecents: 'No conversations yet.', askAbout: 'Ask about',
        today: 'Today', yesterday: 'Yesterday', clearHistory: 'Clear history',
        voiceAsk: 'Ask by voice', voiceListening: 'Listening... tap to stop', voiceUnsupported: 'Voice input is not supported in this browser',
        voiceError: 'Could not access the microphone. Check browser permission and try again.',
        voiceStarted: 'Microphone is active. Speak now.', voiceRecognized: text => `I heard: “${text}”`, voiceDenied: 'Microphone access was denied. Use the site icon by the address bar → Microphone → Allow, then try again.', voiceNoDevice: 'No microphone was found. Connect one and check browser permissions.', voiceNoSpeech: 'I did not hear anything. Tap the microphone and try again.', voiceNetwork: 'Speech recognition could not connect. Check your internet connection and try again.', voiceLanguageUnavailable: 'Speech recognition is unavailable for this language in this browser.',
        rename: 'Rename', copy: 'Copy', copied: 'Copied', helpful: 'Helpful',
        notHelpful: 'Not helpful', typing: 'CityCot AI is typing...',
        pin: 'Pin', unpin: 'Unpin', share: 'Share', delete: 'Delete', pinned: 'Pinned',
        moreOptions: 'More options', shareCopied: 'Question copied to clipboard',
        deleteConfirm: 'Delete this conversation?',
        clearHistoryConfirm: 'Delete all conversations? Pinned ones will be deleted too.',
        faqs: 'FAQs', faqEyebrow: 'HELP CENTRE', faqTitle: 'Frequently Asked Questions',
        faqIntro: 'Find quick answers to common student questions.', faqSearch: 'Search FAQs...',
        faqPopular: 'Popular questions', faqAll: 'All', faqNoResults: 'No questions match your search.',
        faqAsk: 'Ask the chatbot', faqCount: n => `${n} question${n === 1 ? '' : 's'}`,
        faqLoadFailed: 'Could not load the FAQs. Please try again.',
        quickLms: 'LMS password help', quickExams: 'Exam timetable', quickFees: 'Semester fees',
        requestFailed: 'Sorry, I could not connect. Please try again.', copyUnavailable: 'Copy is unavailable',
        sessionTitle: 'CityCot Academic Assistant', online: 'Online', visitor: 'Visitor', publicAccess: 'Public access'
    },
    so: {
        home: 'Bogga hore', information: 'Macluumaad', newChat: 'Sheeko cusub', recents: 'Sheekooyinkii u dambeeyay',
        settings: 'Dejimaha', theme: 'Muuqaalka', light: 'Iftiin', dark: 'Madow',
        clearChat: 'Tirtir sheekada / Dib u bilow', language: 'Luqadda',
        fontSize: 'Cabbirka qoraalka', searchMenu: 'Ka raadi liiska...',
        assistantLabel: 'KAALIYAHA JAAMACADDA', homeHeading: 'Maxaan maanta kaa caawin karaa?',
        startConversation: 'Bilow wada sheekaysi', exploreCampus: 'BARO JAAMACADDAADA',
        universityInfo: 'Macluumaadka jaamacadda', infoIntro: 'Macluumaad kooban oo ku saabsan adeegyada ardayda.',
        chatWelcome: 'Waan diyaar u ahay inaan ku caawiyo.', askAssistant: 'Weydii Kaaliyaha CityCot...',
        writeMessage: 'Qor fariintaada...', chooseOffice: 'Dooro xafiis:',
        noRecents: 'Weli wada sheekaysi ma jiro.', askAbout: 'Weydii wax ku saabsan',
        voiceAsk: 'Ku weydii cod', voiceListening: 'Waan ku dhegaysanayaa... taabo si aad u joojiso', voiceUnsupported: 'Browser-kani ma taageero su\'aalaha codka',
        voiceError: 'Makarafoonka lama heli karo. Hubi oggolaanshaha browser-ka, dabadeed isku day mar kale.',
        voiceStarted: 'Makarafoonku waa diyaar. Hadda hadal.', voiceRecognized: text => `Codkaaga waxaan u maqlay sidan: "${text}"`, voiceDenied: 'Oggolaanshaha makarafoonka waa la diiday. Taabo astaanta qufulka ee ku taal barta cinwaanka; dooro Microphone > Allow, kadibna mar kale isku day.', voiceNoDevice: 'Makarafoon lama helin. Hubi inuu ku xiran yahay iyo in browser-ku heli karo.', voiceNoSpeech: 'Wax cod ah ma maqal. Taabo makarafoonka oo mar kale hadal.', voiceNetwork: 'Adeegga aqoonsiga codku ma xirmi karo. Hubi internetka oo mar kale isku day.', voiceLanguageUnavailable: 'Browser-kani ma aqoonsan karo codka luqaddan.',
        today: 'Maanta', yesterday: 'Shalay', clearHistory: 'Tirtir taariikhda',
        rename: 'Beddel magaca', copy: 'Nuqul ka qaad', copied: 'Waa la koobiyeeyay',
        helpful: 'Way ku caawisay', notHelpful: 'Iima anfacin', typing: 'Kaaliyaha CityCot ayaa qoraya...',
        pin: 'Ku dheji', unpin: 'Ka fur', share: 'La wadaag', delete: 'Tirtir', pinned: 'Kuwa la dhejiyay',
        moreOptions: 'Doorashooyin kale', shareCopied: 'Su\'aasha waa la koobiyeeyay',
        deleteConfirm: 'Ma tirtiraysaa sheekadan?',
        clearHistoryConfirm: 'Ma tirtiraysaa dhammaan sheekooyinka? Kuwa la dhejiyayna waa la tirtirayaa.',
        faqs: 'Su\'aalaha Inta Badan La Is Weydiiyo', faqEyebrow: 'XARUNTA CAAWINAADDA', faqTitle: 'Su\'aalaha Inta Badan La Is Weydiiyo',
        faqIntro: 'Jawaabo kooban oo ku saabsan su\'aalaha ay ardaydu inta badan qabaan.', faqSearch: 'Raadi su\'aal...',
        faqPopular: 'Su\'aalaha ugu caansan', faqAll: 'Dhammaan', faqNoResults: 'Lama helin su\'aal ku habboon raadintaada.',
        faqAsk: 'Su\'aashan weydii kaaliyaha', faqCount: n => `${n} su\'aalood`,
        faqLoadFailed: 'Su\'aalaha lama soo rari karin. Mar kale isku day.',
        quickLms: 'Caawinta furaha sirta LMS', quickExams: 'Jadwalka imtixaannada', quickFees: 'Kharashka simistarka',
        requestFailed: 'Waan ka xumahay, xiriirku wuu go\'ay. Mar kale isku day.', copyUnavailable: 'Nuqul ka qaadashadu ma shaqayn',
        sessionTitle: 'Kaaliyaha Waxbarashada ee CityCot', online: 'Wuu shaqaynayaa', visitor: 'Booqde', publicAccess: 'Gelitaan dadweyne'
    }
};

const officeTranslations = {
    en: {
        'Academic Affairs / Dean’s Office': ['Academic Affairs / Dean’s Office', 'Class schedules, student records, advising, and academic appeals.'],
        "Academic Affairs / Dean's Office": ['Academic Affairs / Dean’s Office', 'Class schedules, student records, advising, and academic appeals.'],
        'Admission Office': ['Admission Office', 'University applications, admission requirements, and document verification.'],
        'Examination Office': ['Examination Office', 'Exam schedules, exam cards, results, and exam appeals.'],
        'Finance Office': ['Finance Office', 'Tuition, semester fees, payment methods, and outstanding balances.'],
        'ICT Office': ['ICT Office', 'LMS access, campus Wi-Fi, student email, the portal, and technical support.'],
        'Library': ['Library', 'Books, borrowing, research resources, study spaces, and opening hours.'],
        'Student Affairs Office': ['Student Affairs Office', 'Student support, campus life, welfare, and extracurricular activities.'],
        'Registrar Office': ['Registrar Office', 'Registration, transcripts, student records, and official letters.'],
        'Reception / Public Relations': ['Reception / Public Relations', 'General enquiries, directions, and public information.']
    },
    so: {
        'Academic Affairs / Dean’s Office': ['Xafiiska Arrimaha Tacliinta / Hormuudka', 'Jadwalka fasallada, diiwaannada ardayda, la-talinta, iyo racfaannada tacliinta.'],
        "Academic Affairs / Dean's Office": ['Xafiiska Arrimaha Tacliinta / Hormuudka', 'Jadwalka fasallada, diiwaannada ardayda, la-talinta, iyo racfaannada tacliinta.'],
        'Admission Office': ['Xafiiska Qaabilaadda Ardayda', 'Codsiga gelitaanka jaamacadda, shuruudaha, iyo hubinta dukumentiyada.'],
        'Examination Office': ['Xafiiska Imtixaanaadka', 'Jadwalka imtixaannada, kaararka, natiijooyinka, iyo racfaannada.'],
        'Finance Office': ['Xafiiska Maaliyadda', 'Khidmadaha waxbarashada iyo semester-ka, hababka lacag-bixinta, iyo deymaha.'],
        'ICT Office': ['Xafiiska ICT-ga', 'Helitaanka LMS, Wi-Fi-ga jaamacadda, iimaylka ardayda, portal-ka, iyo taageerada farsamada.'],
        'Library': ['Maktabadda', 'Buugaagta, amaahda, agabka cilmi-baarista, goobaha waxbarashada, iyo saacadaha shaqada.'],
        'Student Affairs Office': ['Xafiiska Arrimaha Ardayda', 'Taageerada ardayda, nolosha jaamacadda, daryeelka, iyo hawlaha ardayda.'],
        'Registrar Office': ['Xafiiska Diiwaangelinta', 'Diiwaangelinta, transcript-yada, diiwaannada ardayda, iyo waraaqaha rasmiga ah.'],
        'Reception / Public Relations': ['Soo-dhoweynta / Xiriirka Dadweynaha', 'Su’aalaha guud, tilmaamaha goobaha, iyo macluumaadka dadweynaha.']
    }
};

function setupSettings() {
    const panel = document.getElementById('settingsPanel');
    const toggle = document.getElementById('settingsToggle');
    const themeSelect = document.getElementById('themeSelect');
    const languageSelect = document.getElementById('languageSelect');
    const fontRange = document.getElementById('fontSizeRange');
    const fontOutput = document.getElementById('fontSizeValue');

    const savedTheme = localStorage.getItem('citycot-theme') || 'light';
    const savedLanguage = localStorage.getItem('citycot-language') || 'en';
    const savedFontSize = localStorage.getItem('citycot-font-size') || '100';

    document.body.classList.toggle('dark-mode', savedTheme === 'dark');
    themeSelect.value = savedTheme;
    languageSelect.value = savedLanguage;
    fontRange.value = savedFontSize;
    applyFontZoom(savedFontSize);
    applyLanguage(savedLanguage);

    toggle.addEventListener('click', () => {
        const isOpen = panel.hidden;
        panel.hidden = !isOpen;
        toggle.setAttribute('aria-expanded', String(isOpen));
    });

    document.addEventListener('click', event => {
        if (!event.target.closest('.settings-dock')) {
            panel.hidden = true;
            toggle.setAttribute('aria-expanded', 'false');
        }
    });

    themeSelect.addEventListener('change', () => {
        document.body.classList.toggle('dark-mode', themeSelect.value === 'dark');
        localStorage.setItem('citycot-theme', themeSelect.value);
    });

    languageSelect.addEventListener('change', () => {
        localStorage.setItem('citycot-language', languageSelect.value);
        applyLanguage(languageSelect.value);
    });

    fontRange.addEventListener('input', () => {
        applyFontZoom(fontRange.value);
        localStorage.setItem('citycot-font-size', fontRange.value);
    });

    document.getElementById('clearChatBtn').addEventListener('click', resetConversation);
    document.getElementById('clearHistoryBtn').addEventListener('click', clearRecentHistory);
}

function applyLanguage(language) {
    const translations = uiTranslations[language] || uiTranslations.en;
    document.documentElement.lang = language;
    document.querySelectorAll('[data-i18n]').forEach(element => {
        const translation = translations[element.dataset.i18n];
        if (translation) element.textContent = translation;
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(element => {
        const translation = translations[element.dataset.i18nPlaceholder];
        if (translation) element.placeholder = translation;
    });
    document.querySelectorAll('.quick-prompt').forEach(button => {
        button.dataset.prompt = button.dataset[`prompt${language === 'so' ? 'So' : 'En'}`];
    });
    const clearHistoryButton = document.getElementById('clearHistoryBtn');
    if (clearHistoryButton) {
        clearHistoryButton.title = translations.clearHistory;
        clearHistoryButton.setAttribute('aria-label', translations.clearHistory);
    }
    const emptyRecent = document.querySelector('#recentList .recent-empty');
    if (emptyRecent) emptyRecent.textContent = translations.noRecents;
    if (document.getElementById('recentList')) renderRecentHistory();
    if (Object.keys(officesData).length) renderOffices();
    if (faqData) renderFaqs();
    setupVoiceInputButtons();
}

function applyFontZoom(percent) {
    document.body.style.zoom = `${Number(percent)}%`;
    const output = document.getElementById('fontSizeValue');
    if (output) output.value = `${percent}%`;
}

function resetConversation() {
    conversationVersion += 1;
    chatContext = {};
    activeOffice = null;
    switchTab('chat');
    const messages = document.getElementById('chatMessages');
    messages.querySelectorAll('.message-row').forEach(message => message.remove());
    const welcome = document.getElementById('centerWelcome');
    const bottomBar = document.getElementById('bottomInputBar');
    welcome.style.display = 'flex';
    bottomBar.style.display = 'none';
    document.getElementById('userInputCenter').value = '';
    document.getElementById('userInputBottom').value = '';
    document.getElementById('settingsPanel').hidden = true;
    document.getElementById('settingsToggle').setAttribute('aria-expanded', 'false');
}

function loadRecentHistory() {
    try {
        recentSearches = JSON.parse(localStorage.getItem('citycot-recents') || '[]');
        if (!Array.isArray(recentSearches)) recentSearches = [];
    } catch {
        recentSearches = [];
    }
    renderRecentHistory();
}

function saveRecentHistory() {
    localStorage.setItem('citycot-recents', JSON.stringify(recentSearches));
    renderRecentHistory();
}

function recentLabels() {
    const language = localStorage.getItem('citycot-language') || 'en';
    return { language, labels: uiTranslations[language] || uiTranslations.en };
}

function renderRecentHistory() {
    const list = document.getElementById('recentList');
    if (!list) return;
    closeRecentMenu();
    list.replaceChildren();
    const { language, labels } = recentLabels();
    if (!recentSearches.length) {
        const empty = document.createElement('li');
        empty.className = 'recent-empty';
        empty.textContent = labels.noRecents;
        list.appendChild(empty);
        return;
    }

    const byNewest = (a, b) => b.createdAt - a.createdAt;
    const pinned = recentSearches.filter(entry => entry.pinned).sort(byNewest);
    const others = recentSearches.filter(entry => !entry.pinned).sort(byNewest);

    const addHeading = text => {
        const heading = document.createElement('li');
        heading.className = 'recent-group-label';
        heading.textContent = text;
        list.appendChild(heading);
    };

    if (pinned.length) {
        addHeading(labels.pinned);
        pinned.forEach(entry => list.appendChild(buildRecentItem(entry, labels)));
    }

    let currentGroup = '';
    others.forEach(entry => {
        const date = new Date(entry.createdAt);
        const today = new Date();
        const yesterday = new Date();
        yesterday.setDate(today.getDate() - 1);
        const dateKey = value => `${value.getFullYear()}-${value.getMonth()}-${value.getDate()}`;
        const group = dateKey(date) === dateKey(today) ? labels.today
            : dateKey(date) === dateKey(yesterday) ? labels.yesterday
                : date.toLocaleDateString(language === 'so' ? 'so' : 'en', { month: 'short', day: 'numeric', year: 'numeric' });
        if (group !== currentGroup) {
            addHeading(group);
            currentGroup = group;
        }
        list.appendChild(buildRecentItem(entry, labels));
    });
}

function buildRecentItem(entry, labels) {
    const item = document.createElement('li');
    item.className = 'recent-item';
    item.dataset.recentId = entry.id;

    const openButton = document.createElement('button');
    openButton.type = 'button';
    openButton.className = 'recent-open';
    openButton.innerHTML = `<i class="${entry.pinned ? 'fa-solid fa-thumbtack' : 'fa-regular fa-message'}" aria-hidden="true"></i>`;
    const title = document.createElement('span');
    title.className = 'recent-title';
    title.textContent = entry.title;
    openButton.append(title);
    openButton.title = entry.title;
    // Re-ask the saved question without creating a duplicate history entry.
    openButton.addEventListener('click', () => sendQuickMessage(entry.query || entry.title, { fromHistory: true }));

    const moreButton = document.createElement('button');
    moreButton.type = 'button';
    moreButton.className = 'recent-more';
    moreButton.innerHTML = '<i class="fa-solid fa-ellipsis" aria-hidden="true"></i>';
    moreButton.title = labels.moreOptions;
    moreButton.setAttribute('aria-label', `${labels.moreOptions}: ${entry.title}`);
    moreButton.setAttribute('aria-haspopup', 'menu');
    moreButton.setAttribute('aria-expanded', 'false');
    moreButton.addEventListener('click', event => {
        event.stopPropagation();
        const alreadyOpen = openRecentMenuId === entry.id;
        closeRecentMenu();
        if (!alreadyOpen) openRecentMenu(entry.id, moreButton);
    });

    item.append(openButton, moreButton);
    return item;
}

// ---- The "⋯" menu (one shared element, positioned next to the clicked item) ----
let openRecentMenuId = null;

function getRecentMenu() {
    let menu = document.getElementById('recentMenu');
    if (menu) return menu;
    menu = document.createElement('div');
    menu.id = 'recentMenu';
    menu.className = 'recent-menu';
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    menu.addEventListener('click', event => event.stopPropagation());
    document.body.appendChild(menu);
    document.addEventListener('click', closeRecentMenu);
    document.addEventListener('keydown', handleRecentMenuKeys);
    window.addEventListener('resize', closeRecentMenu);
    document.querySelector('.nav-menu')?.addEventListener('scroll', closeRecentMenu);
    return menu;
}

function openRecentMenu(id, anchor) {
    const entry = recentSearches.find(item => item.id === id);
    if (!entry) return;
    const { labels } = recentLabels();
    const menu = getRecentMenu();
    const actions = [
        { key: 'P', icon: 'fa-thumbtack', label: entry.pinned ? labels.unpin : labels.pin, run: () => togglePinRecent(id) },
        { key: 'R', icon: 'fa-pen', label: labels.rename, run: () => startRenameRecent(id) },
        { key: 'S', icon: 'fa-arrow-up-from-bracket', label: labels.share, run: () => shareRecent(id) },
        { key: 'D', icon: 'fa-trash-can', label: labels.delete, run: () => deleteRecent(id), danger: true },
    ];
    menu.replaceChildren();
    actions.forEach((action, index) => {
        if (action.danger) {
            const divider = document.createElement('div');
            divider.className = 'recent-menu-divider';
            menu.appendChild(divider);
        }
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `recent-menu-item${action.danger ? ' danger' : ''}`;
        button.setAttribute('role', 'menuitem');
        button.dataset.key = action.key;
        button.innerHTML = `<i class="fa-solid ${action.icon}" aria-hidden="true"></i>`;
        const text = document.createElement('span');
        text.textContent = action.label;
        const shortcut = document.createElement('kbd');
        shortcut.textContent = action.key;
        button.append(text, shortcut);
        button.addEventListener('click', () => {
            closeRecentMenu();
            action.run();
        });
        menu.appendChild(button);
        if (index === 0) setTimeout(() => button.focus(), 0);
    });

    menu.hidden = false;
    const rect = anchor.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const left = Math.min(rect.right + 6, window.innerWidth - menuRect.width - 8);
    const top = Math.min(rect.top, window.innerHeight - menuRect.height - 8);
    menu.style.left = `${Math.max(8, left)}px`;
    menu.style.top = `${Math.max(8, top)}px`;
    openRecentMenuId = id;
    anchor.setAttribute('aria-expanded', 'true');
    anchor.closest('.recent-item')?.classList.add('menu-open');
}

function closeRecentMenu() {
    const menu = document.getElementById('recentMenu');
    if (menu) menu.hidden = true;
    document.querySelectorAll('.recent-item.menu-open').forEach(item => {
        item.classList.remove('menu-open');
        item.querySelector('.recent-more')?.setAttribute('aria-expanded', 'false');
    });
    openRecentMenuId = null;
}

function handleRecentMenuKeys(event) {
    if (!openRecentMenuId) return;
    const menu = document.getElementById('recentMenu');
    if (event.key === 'Escape') {
        const anchor = document.querySelector(`.recent-item[data-recent-id="${openRecentMenuId}"] .recent-more`);
        closeRecentMenu();
        anchor?.focus();
        return;
    }
    const items = [...menu.querySelectorAll('.recent-menu-item')];
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const index = items.indexOf(document.activeElement);
        const step = event.key === 'ArrowDown' ? 1 : -1;
        items[(index + step + items.length) % items.length].focus();
        return;
    }
    const match = items.find(button => button.dataset.key === event.key.toUpperCase());
    if (match && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        match.click();
    }
}

// ---- Menu actions ----
function togglePinRecent(id) {
    const entry = recentSearches.find(item => item.id === id);
    if (!entry) return;
    entry.pinned = !entry.pinned;
    saveRecentHistory();
}

function startRenameRecent(id) {
    const entry = recentSearches.find(item => item.id === id);
    const item = document.querySelector(`.recent-item[data-recent-id="${id}"]`);
    if (!entry || !item) return;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'recent-rename-input';
    input.value = entry.title;
    input.setAttribute('aria-label', recentLabels().labels.rename);
    item.replaceChildren(input);
    input.focus();
    input.select();

    let finished = false;
    const finish = save => {
        if (finished) return;
        finished = true;
        const value = input.value.trim();
        if (save && value && value !== entry.title) {
            // Keep the original question so clicking the item still asks it.
            if (!entry.query) entry.query = entry.title;
            entry.title = value;
            saveRecentHistory();
        } else {
            renderRecentHistory();
        }
    };
    input.addEventListener('keydown', event => {
        if (event.key === 'Enter') finish(true);
        if (event.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('click', event => event.stopPropagation());
}

async function shareRecent(id) {
    const entry = recentSearches.find(item => item.id === id);
    if (!entry) return;
    const text = entry.query || entry.title;
    try {
        if (navigator.share) {
            await navigator.share({ title: 'CityCot AI', text });
            return;
        }
        await navigator.clipboard.writeText(text);
        showToast(recentLabels().labels.shareCopied);
    } catch (error) {
        if (error && error.name === 'AbortError') return;  // the user closed the share sheet
        showToast(recentLabels().labels.copyUnavailable);
    }
}

function deleteRecent(id) {
    const entry = recentSearches.find(item => item.id === id);
    if (!entry) return;
    if (!window.confirm(`${recentLabels().labels.deleteConfirm}\n\n"${entry.title}"`)) return;
    recentSearches = recentSearches.filter(item => item.id !== id);
    saveRecentHistory();
}

function clearRecentHistory() {
    if (!recentSearches.length) return;
    if (!window.confirm(recentLabels().labels.clearHistoryConfirm)) return;
    recentSearches = [];
    saveRecentHistory();
}

function showToast(message, duration = 2200) {
    let toast = document.getElementById('appToast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'appToast';
        toast.className = 'app-toast';
        toast.setAttribute('role', 'status');
        document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => toast.classList.remove('show'), duration);
}

function setupPopupEvents(btnId, popupId) {
    const btn = document.getElementById(btnId);
    const popup = document.getElementById(popupId);

    if(btn && popup) {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const opening = !popup.classList.contains('show');
            popup.classList.toggle('show', opening);
            if (opening) {
                // Keep the office picker next to the + button on both the welcome
                // composer and the bottom composer, including on small screens.
                const buttonRect = btn.getBoundingClientRect();
                const popupWidth = Math.min(360, window.innerWidth - 32);
                popup.style.left = `${Math.max(16, Math.min(buttonRect.left, window.innerWidth - popupWidth - 16))}px`;
                popup.style.top = '16px';
                const popupHeight = popup.offsetHeight;
                const top = buttonRect.top - popupHeight - 10;
                popup.style.top = `${Math.max(16, top)}px`;
            }
        });
    }

    document.addEventListener('click', () => {
        if(popup) popup.classList.remove('show');
    });
}

async function fetchOffices() {
    const res = await fetch('/api/offices');
    officesData = await res.json();
    renderOffices();
}

function renderOffices() {
    const homeGrid = document.getElementById('officeGridHome');
    const infoGrid = document.getElementById('officeGridInfo');
    const popupList = document.getElementById('popupOfficeList');

    if(!homeGrid) return;

    homeGrid.innerHTML = '';
    infoGrid.innerHTML = '';
    popupList.innerHTML = '';

    Object.keys(officesData).forEach(key => {
        const item = officesData[key];
        const locale = document.documentElement.lang === 'so' ? 'so' : 'en';
        const localized = officeTranslations[locale][key];
        const title = localized ? localized[0] : item.title;
        const description = localized ? localized[1] : item.desc;

        // Home View Cards (Sida Sawirka 9aad - leh icon iyo arrow)
        const homeCardHTML = `
            <div class="office-card" onclick="selectOfficeFromUI('${key}')">
                <i class="fa-solid ${item.icon}"></i>
                <div style="flex: 1;">
                    <div style="font-weight: 600; font-size: 15px; color:#1e293b;">${title}</div>
                </div>
                <i class="fa-solid fa-arrow-right-long" style="color: #0056b3; font-size: 14px;"></i>
            </div>
        `;
        homeGrid.innerHTML += homeCardHTML;

        // Information View Cards (Sida Sawirada 10aad & 11aad - leh sharaxaad iyo ask link)
        const infoCardHTML = `
            <div class="office-card info-card" onclick="selectOfficeFromUI('${key}')">
                <i class="fa-solid ${item.icon}" style="font-size: 28px; margin-bottom: 10px;"></i>
                <div style="font-weight: 700; font-size: 16px; color:#1e293b; margin-bottom: 6px;">${title}</div>
                <div style="font-size: 13.5px; color: #64748b; margin-bottom: 15px; line-height: 1.5;">${description}</div>
                <div style="color: #0056b3; font-weight: 600; font-size: 13.5px;">${(uiTranslations[document.documentElement.lang] || uiTranslations.en).askAbout} ${title.toLowerCase()} &rarr;</div>
            </div>
        `;
        infoGrid.innerHTML += infoCardHTML;

        // Popup List
        const popupHTML = `
            <div class="popup-item" onclick="selectOfficeFromUI('${key}')">
                <i class="fa-solid ${item.icon}"></i>
                <span style="font-size: 14px; font-weight: 500;">${title}</span>
            </div>
        `;
        popupList.innerHTML += popupHTML;
    });
}

function switchTab(tab) {
    document.getElementById('homeView').style.display = tab === 'home' ? 'block' : 'none';
    document.getElementById('infoView').style.display = tab === 'info' ? 'block' : 'none';
    document.getElementById('faqView').style.display = tab === 'faq' ? 'block' : 'none';
    document.getElementById('chatView').style.display = tab === 'chat' ? 'flex' : 'none';

    document.querySelectorAll('.menu-item').forEach(el => {
        el.classList.toggle('active', el.dataset.tab === tab);
    });
    if (tab === 'faq') loadFaqs();
}

function addToRecents(text) {
    // Asking the same question again moves it to the top instead of duplicating it.
    const normalized = text.trim().toLowerCase();
    const existing = recentSearches.find(item => (item.query || item.title).trim().toLowerCase() === normalized);
    if (existing) {
        existing.createdAt = Date.now();
    } else {
        recentSearches.unshift({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            title: text,
            createdAt: Date.now(),
            pinned: false
        });
    }
    saveRecentHistory();
}

function filterSidebar() {
    const query = document.getElementById('sidebarSearch').value.toLowerCase();
    const items = document.querySelectorAll('.recent-item');
    
    items.forEach(item => {
        const text = item.textContent.toLowerCase();
        item.style.display = text.includes(query) ? 'flex' : 'none';
    });
}

function selectOfficeFromUI(officeName) {
    switchTab('chat');
    document.getElementById('officePopup').classList.remove('show');
    activeOffice = officeName;
    activateChatUI();
    addToRecents(officeName);
    appendMessage(officeName, 'user');
    requestAssistant({ office: officeName, lang: localStorage.getItem('citycot-language') || 'en' });
}

function sendMessage(source) {
    const inputId = source === 'center' ? 'userInputCenter' : 'userInputBottom';
    const input = document.getElementById(inputId);
    const text = input ? input.value.trim() : '';
    
    if (!text) return;

    activateChatUI();
    addToRecents(text);
    appendMessage(text, 'user');
    input.value = '';
    requestAssistant({ message: text, lang: localStorage.getItem('citycot-language') || 'en', ...(activeOffice ? { office: activeOffice } : {}) });
}

function setupVoiceInputButtons() {
    const language = localStorage.getItem('citycot-language') || 'en';
    const labels = uiTranslations[language] || uiTranslations.en;
    const supported = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
    document.querySelectorAll('.btn-voice').forEach(button => {
        button.disabled = false;
        button.setAttribute('aria-disabled', String(!supported));
        button.title = supported ? labels.voiceAsk : labels.voiceUnsupported;
        button.setAttribute('aria-label', button.title);
    });
}

function startVoiceInput(source) {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const language = localStorage.getItem('citycot-language') || 'en';
    const labels = uiTranslations[language] || uiTranslations.en;
    if (!Recognition) {
        showToast(labels.voiceUnsupported, 4500);
        return;
    }
    if (speechRecognition) {
        speechRecognition.stop();
        return;
    }

    const recognition = new Recognition();
    speechRecognition = recognition;
    let recognitionError = false;
    recognition.lang = language === 'so' ? 'so-SO' : 'en-US';
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onstart = () => {
        showToast(labels.voiceStarted, 7000);
        document.querySelectorAll('.btn-voice').forEach(button => {
            button.classList.add('listening');
            button.setAttribute('aria-pressed', 'true');
            button.title = labels.voiceListening;
            button.setAttribute('aria-label', labels.voiceListening);
        });
    };
    recognition.onresult = event => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        const input = document.getElementById(source === 'center' ? 'userInputCenter' : 'userInputBottom');
        if (!transcript || !input) return;
        input.value = transcript;
        showToast(labels.voiceRecognized(transcript));
        sendMessage(source);
    };
    recognition.onerror = event => {
        const messages = {
            'not-allowed': labels.voiceDenied,
            'service-not-allowed': labels.voiceDenied,
            'audio-capture': labels.voiceNoDevice,
            'no-speech': labels.voiceNoSpeech,
            'network': labels.voiceNetwork,
            'language-not-supported': labels.voiceLanguageUnavailable
        };
        if (event.error !== 'aborted') {
            recognitionError = true;
            showToast(messages[event.error] || labels.voiceError, 6000);
        }
    };
    recognition.onend = () => {
        if (speechRecognition === recognition) speechRecognition = null;
        document.querySelectorAll('.btn-voice').forEach(button => {
            button.classList.remove('listening');
            button.removeAttribute('aria-pressed');
            button.title = recognitionError ? labels.voiceError : labels.voiceAsk;
            button.setAttribute('aria-label', button.title);
        });
        if (recognitionError) setTimeout(setupVoiceInputButtons, 6000);
    };
    try {
        recognition.start();
    } catch (error) {
        speechRecognition = null;
    }
}

function sendQuickMessage(text, options = {}) {
    switchTab('chat');
    activateChatUI();
    if (!options.fromHistory) addToRecents(text);
    appendMessage(text, 'user');
    requestAssistant({ message: text, lang: localStorage.getItem('citycot-language') || 'en', ...(activeOffice ? { office: activeOffice } : {}) });
}

function sendSuggestedPrompt(button) {
    const prompt = button.dataset.prompt;
    const input = document.getElementById('userInputCenter');
    if (!prompt || !input) return;
    input.value = prompt;
    sendMessage('center');
}

async function requestAssistant(payload) {
    const requestVersion = conversationVersion;
    const typing = appendTypingIndicator();
    try {
        const responsePromise = fetch('/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...payload, context: chatContext })
        }).then(response => {
            if (!response.ok) throw new Error('Request failed');
            return response.json();
        });
        const [data] = await Promise.all([
            responsePromise,
            new Promise(resolve => setTimeout(resolve, 1100))
        ]);
        typing.remove();
        if (requestVersion !== conversationVersion) return;
        chatContext = data.context || {};
        const row = appendMessage(data.reply || '', 'bot');
        if (Array.isArray(data.suggestions) && data.suggestions.length) addSuggestionChips(row, data.suggestions);
    } catch (error) {
        typing.remove();
        if (requestVersion !== conversationVersion) return;
        const language = localStorage.getItem('citycot-language') || 'en';
        appendMessage(uiTranslations[language].requestFailed, 'bot');
    }
}

function addSuggestionChips(row, suggestions) {
    // "Did you mean ...?" options as buttons; clicking one asks that question.
    const message = row.querySelector('.message.bot');
    const chips = document.createElement('div');
    chips.className = 'suggestion-chips';
    suggestions.forEach((suggestion, index) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'suggestion-chip';
        const number = document.createElement('span');
        number.className = 'suggestion-number';
        number.textContent = String(index + 1);
        const text = document.createElement('span');
        text.textContent = suggestion.text;
        chip.append(number, text);
        chip.addEventListener('click', () => {
            chips.querySelectorAll('button').forEach(button => { button.disabled = true; });
            chip.classList.add('chosen');
            // Send the option's number so the bot answers exactly that question.
            activateChatUI();
            appendMessage(suggestion.text, 'user');
            requestAssistant({ message: String(index + 1), lang: localStorage.getItem('citycot-language') || 'en' });
        });
        chips.appendChild(chip);
    });
    message.insertAdjacentElement('afterend', chips);
    const box = document.getElementById('chatMessages');
    box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
}

function handleKeyPress(e, source) {
    if (e.key === 'Enter') {
        sendMessage(source);
    }
}

function activateChatUI() {
    const welcomeCenter = document.getElementById('centerWelcome');
    const bottomBar = document.getElementById('bottomInputBar');

    if(welcomeCenter) welcomeCenter.style.display = 'none';
    if(bottomBar) bottomBar.style.display = 'flex';
}

function appendMessage(text, sender) {
    const box = document.getElementById('chatMessages');
    const rowDiv = document.createElement('div');
    rowDiv.className = `message-row ${sender}`;

    const avatar = document.createElement('div');
    avatar.className = `message-avatar ${sender}`;
    if (sender === 'bot') {
        avatar.innerHTML = BOT_AVATAR_SVG;
        avatar.setAttribute('aria-label', 'CityCot AI');
    } else {
        const userName = document.querySelector('.user-avatar')?.textContent.trim() || 'U';
        avatar.textContent = userName.charAt(0).toUpperCase();
        avatar.setAttribute('aria-label', 'You');
    }

    const stack = document.createElement('div');
    stack.className = 'message-stack';
    const msgDiv = document.createElement('div');
    msgDiv.className = `message ${sender}`;
    if (sender === 'bot') msgDiv.innerHTML = text;
    else msgDiv.textContent = text;
    if (sender === 'bot') msgDiv.dataset.responseId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    stack.appendChild(msgDiv);
    if (sender === 'bot') {
        const actions = document.createElement('div');
        actions.className = 'message-actions';
        const copyButton = document.createElement('button');
        copyButton.type = 'button';
        copyButton.innerHTML = '<i class="fa-regular fa-copy" aria-hidden="true"></i>';
        copyButton.title = uiTranslations[localStorage.getItem('citycot-language') || 'en'].copy;
        copyButton.setAttribute('aria-label', copyButton.title);
        copyButton.addEventListener('click', () => copyResponse(msgDiv, copyButton));
        actions.appendChild(copyButton);

        [['fa-thumbs-up', 'helpful'], ['fa-thumbs-down', 'notHelpful']].forEach(([icon, key]) => {
            const feedbackButton = document.createElement('button');
            feedbackButton.type = 'button';
            feedbackButton.innerHTML = `<i class="fa-regular ${icon}" aria-hidden="true"></i>`;
            feedbackButton.title = uiTranslations[localStorage.getItem('citycot-language') || 'en'][key];
            feedbackButton.setAttribute('aria-label', feedbackButton.title);
            feedbackButton.setAttribute('aria-pressed', 'false');
            feedbackButton.addEventListener('click', () => {
                const wasSelected = feedbackButton.getAttribute('aria-pressed') === 'true';
                actions.querySelectorAll('[aria-pressed]').forEach(button => button.setAttribute('aria-pressed', 'false'));
                let feedback = [];
                try { feedback = JSON.parse(localStorage.getItem('citycot-feedback') || '[]'); } catch { feedback = []; }
                feedback = feedback.filter(item => item.responseId !== msgDiv.dataset.responseId);
                if (!wasSelected) {
                    feedbackButton.setAttribute('aria-pressed', 'true');
                    feedback.push({ responseId: msgDiv.dataset.responseId, rating: key, createdAt: Date.now() });
                }
                localStorage.setItem('citycot-feedback', JSON.stringify(feedback));
            });
            actions.appendChild(feedbackButton);
        });
        stack.appendChild(actions);
    }

    if (sender === 'bot') rowDiv.append(avatar, stack);
    else rowDiv.append(stack, avatar);
    box.appendChild(rowDiv);
    box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
    return rowDiv;
}

function appendTypingIndicator() {
    const row = document.createElement('div');
    row.className = 'message-row bot typing-row';
    const avatar = document.createElement('div');
    avatar.className = 'message-avatar bot thinking';
    avatar.innerHTML = BOT_AVATAR_SVG;
    const bubble = document.createElement('div');
    bubble.className = 'typing-bubble';
    const language = localStorage.getItem('citycot-language') || 'en';
    bubble.append(document.createTextNode(`${uiTranslations[language].typing} `));
    const dots = document.createElement('span');
    dots.className = 'typing-dots';
    dots.innerHTML = '<i></i><i></i><i></i>';
    bubble.appendChild(dots);
    row.append(avatar, bubble);
    document.getElementById('chatMessages').appendChild(row);
    const box = document.getElementById('chatMessages');
    box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
    return row;
}

async function copyResponse(message, button) {
    const language = localStorage.getItem('citycot-language') || 'en';
    try {
        await navigator.clipboard.writeText(message.innerText);
        button.title = uiTranslations[language].copied;
        button.classList.add('copied');
        setTimeout(() => {
            button.title = uiTranslations[language].copy;
            button.classList.remove('copied');
        }, 1400);
    } catch (error) {
        button.title = uiTranslations[language].copyUnavailable;
    }
}

// ---------------------------------------------------------------------------
// FAQs page: lists the chatbot's own stored questions and answers by office.
// ---------------------------------------------------------------------------
let faqData = null;
let faqLoading = null;
let faqActiveOffice = 'all';

function faqLang() {
    const language = localStorage.getItem('citycot-language') || 'en';
    return { language, labels: uiTranslations[language] || uiTranslations.en };
}

function loadFaqs() {
    if (faqData) return Promise.resolve(faqData);
    if (faqLoading) return faqLoading;
    const search = document.getElementById('faqSearch');
    if (search && !search.dataset.bound) {
        search.dataset.bound = '1';
        search.addEventListener('input', renderFaqList);
    }
    faqLoading = fetch('/api/faqs')
        .then(response => {
            if (!response.ok) throw new Error('Request failed');
            return response.json();
        })
        .then(data => {
            faqData = data;
            renderFaqs();
            return data;
        })
        .catch(() => {
            const list = document.getElementById('faqList');
            if (list) list.textContent = faqLang().labels.faqLoadFailed;
        })
        .finally(() => { faqLoading = null; });
    return faqLoading;
}

function faqText(item, language) {
    return language === 'so'
        ? { question: item.q_so, answer: item.a_so || item.a_en }
        : { question: item.q_en, answer: item.a_en || item.a_so };
}

function normalizeForSearch(value) {
    return (value || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2019\u0027]/g, '');
}

function renderFaqs() {
    if (!faqData) return;
    renderFaqCategories();
    renderFaqPopular();
    renderFaqList();
}

function renderFaqCategories() {
    const container = document.getElementById('faqCategories');
    if (!container) return;
    const { language, labels } = faqLang();
    container.replaceChildren();
    const options = [{ key: 'all', title: labels.faqAll, icon: 'fa-layer-group' }].concat(
        faqData.offices.map(office => ({
            key: office.key,
            title: language === 'so' ? office.title_so : office.title,
            icon: office.icon,
        }))
    );
    options.forEach(option => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `faq-chip${faqActiveOffice === option.key ? ' active' : ''}`;
        chip.setAttribute('role', 'tab');
        chip.setAttribute('aria-selected', String(faqActiveOffice === option.key));
        chip.innerHTML = `<i class="fa-solid ${option.icon}" aria-hidden="true"></i>`;
        chip.append(document.createTextNode(option.title));
        chip.addEventListener('click', () => {
            faqActiveOffice = option.key;
            renderFaqCategories();
            renderFaqList();
        });
        container.appendChild(chip);
    });
}

function renderFaqPopular() {
    const container = document.getElementById('faqPopular');
    if (!container) return;
    const { language } = faqLang();
    const byId = {};
    faqData.offices.forEach(office => office.faqs.forEach(item => { byId[item.id] = item; }));
    container.replaceChildren();
    faqData.popular.map(id => byId[id]).filter(Boolean).forEach(item => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'faq-popular-item';
        button.innerHTML = '<i class="fa-regular fa-comment-dots" aria-hidden="true"></i>';
        const text = document.createElement('span');
        text.textContent = faqText(item, language).question;
        button.append(text);
        button.addEventListener('click', () => faqQuickAsk(item));
        container.appendChild(button);
    });
}

function renderFaqList() {
    const list = document.getElementById('faqList');
    const empty = document.getElementById('faqEmpty');
    const popular = document.getElementById('faqPopularSection');
    if (!list || !faqData) return;
    const { language, labels } = faqLang();
    const query = normalizeForSearch(document.getElementById('faqSearch')?.value.trim());
    list.replaceChildren();
    let shown = 0;

    faqData.offices.forEach(office => {
        if (faqActiveOffice !== 'all' && faqActiveOffice !== office.key) return;
        const matches = office.faqs.filter(item => {
            if (!query) return true;
            const { question, answer } = faqText(item, language);
            return normalizeForSearch(`${question} ${answer}`).includes(query);
        });
        if (!matches.length) return;
        shown += matches.length;

        const section = document.createElement('section');
        section.className = 'faq-office';
        const heading = document.createElement('h3');
        heading.innerHTML = `<i class="fa-solid ${office.icon}" aria-hidden="true"></i>`;
        heading.append(document.createTextNode(language === 'so' ? office.title_so : office.title));
        const count = document.createElement('span');
        count.className = 'faq-count';
        count.textContent = labels.faqCount(matches.length);
        heading.append(count);
        section.appendChild(heading);

        matches.forEach(item => {
            const { question, answer } = faqText(item, language);
            const details = document.createElement('details');
            details.className = 'faq-item';
            if (query) details.open = matches.length <= 3;
            const summary = document.createElement('summary');
            summary.textContent = question;
            const body = document.createElement('div');
            body.className = 'faq-answer';
            const answerText = document.createElement('div');
            answerText.className = 'faq-answer-text';
            answerText.textContent = answer;  // stored answer, shown as plain text
            const ask = document.createElement('button');
            ask.type = 'button';
            ask.className = 'faq-ask';
            ask.innerHTML = '<i class="fa-solid fa-paper-plane" aria-hidden="true"></i>';
            ask.append(document.createTextNode(labels.faqAsk));
            ask.addEventListener('click', () => faqQuickAsk(item));
            body.append(answerText, ask);
            details.append(summary, body);
            section.appendChild(details);
        });
        list.appendChild(section);
    });

    if (popular) popular.hidden = Boolean(query) || faqActiveOffice !== 'all';
    if (empty) empty.hidden = shown > 0;
}

function faqQuickAsk(item) {
    // Sends the stored question to the chatbot, which returns the same stored answer.
    activeOffice = null;
    sendQuickMessage(faqText(item, faqLang().language).question);
}
