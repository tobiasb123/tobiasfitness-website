export const CONTRACT_TEMPLATE = {
  id: 'tbfitness-forloebsaftale-v1.2',
  version: '1.2',
  status: 'draft' as const,
  title: 'Forløbsaftale og samtykkeerklæring',
  company: {
    name: 'TBFitness',
    owner: 'Tobias Bastholm',
    cvr: '46386167',
    address: 'Østre Havnevej 11c, 4300 Holbæk',
    email: 'pt@tbfitness.dk',
    phone: '61 72 25 24',
    privacyPolicyUrl: '/docs/TBFitness_Privatlivspolitik_v1.0.md',
  },
  sections: [
    ['§ 1. Aftalens formål og gyldighed', `Denne aftale indgås mellem TBFitness, herefter benævnt træneren, og kunden.
Aftalen gælder for alle personlige træningsforløb og onlineforløb hos TBFitness med en varighed på én måned eller derover.
Formålet med aftalen er at sikre et trygt, professionelt og gennemsigtigt samarbejde, hvor begge parter er bekendt med deres rettigheder, ansvar og forpligtelser.`],
    ['§ 2. Helbred, sygdomme og eksisterende skader', `Kunden forpligter sig til efter bedste overbevisning at informere træneren om relevante helbredsmæssige forhold, der kan have betydning for træningen.
Dette omfatter blandt andet eksisterende og tidligere skader, fysiske begrænsninger, sygdomme og helbredsmæssige udfordringer, medicin og ændringer i kundens helbred under forløbet.
Kunden skal informere træneren om smerter, ubehag eller andre symptomer, der opstår før, under eller efter træningen.
Ved tvivl om kundens helbredsmæssige egnethed til træning kan træneren anbefale, at kunden søger lægelig vurdering, inden træningen påbegyndes eller fortsættes.
TBFitness tilbyder personlig træning og ikke lægefaglig diagnosticering eller behandling.`],
    ['§ 3. Ansvar og sikkerhed under træningen', `TBFitness forpligter sig til at planlægge og gennemføre træningen fagligt forsvarligt med udgangspunkt i kundens individuelle niveau, målsætninger og kendte helbredsmæssige forhold.
Kunden er bekendt med, at fysisk aktivitet og styrketræning indebærer en naturlig risiko for blandt andet muskelømhed, overbelastning og skader.
Kunden forpligter sig til at følge trænerens sikkerhedsanvisninger og gøre opmærksom på eventuelt ubehag.
Kunden har til enhver tid ret til at afbryde en øvelse eller træningssession, hvis kunden føler sig utilpas eller utryg.
Ved selvstændig træning, herunder onlineforløb, skal kunden følge de udleverede træningsanvisninger og undlade at gennemføre øvelser, som kunden ikke føler sig i stand til at udføre forsvarligt.
Aftalen fritager ikke TBFitness for ansvar som følge af fejl, forsømmelser eller uforsvarlig træningsvejledning efter gældende dansk ret.`],
    ['§ 4. Håndtering af skader og uventede hændelser', `Hvis der opstår en skade, akut sygdom eller anden uventet hændelse under en fysisk træningssession, følges følgende procedure:
1. Den pågældende træningsaktivitet stoppes omgående.
2. Situationen vurderes inden for trænerens kompetenceområde.
3. Der ydes relevant førstehjælp, hvis nødvendigt og muligt.
4. Ved alvorlige eller akutte hændelser kontaktes alarmcentralen på 112.
5. Kunden anbefales at søge relevant sundhedsfaglig hjælp, hvis situationen kræver det.
6. Hændelsen dokumenteres i nødvendigt omfang og på et lovligt behandlingsgrundlag.
7. Det videre træningsforløb vurderes i samarbejde med kunden.
Ved skader eller sygdom under selvstændig træning skal kunden afbryde træningen, søge relevant hjælp og efterfølgende orientere TBFitness, når det er muligt.`],
    ['§ 5. Forventninger og resultater', `TBFitness arbejder målrettet på at hjælpe kunden med at opnå sine individuelle træningsmål.
Resultaterne af et træningsforløb afhænger af flere faktorer, herunder kundens træningsindsats, kost, søvn, restitution, helbred og individuelle forudsætninger.
TBFitness kan derfor ikke garantere bestemte resultater, herunder et bestemt vægttab, muskeltilvækst eller styrkefremgang.
Dette ændrer ikke TBFitness' forpligtelse til at levere de aftalte ydelser fagligt forsvarligt.`],
    ['§ 6. Afbud og ombooking', `Afbud til en planlagt træningssession skal meddeles TBFitness mindst 24 timer inden træningssessionens planlagte starttidspunkt.
Afbud skal meddeles via en af de aftalte kommunikationskanaler.
Ved rettidigt afbud kan kunden ombooke træningssessionen uden yderligere omkostninger.
Ved afbud mindre end 24 timer før starttidspunktet opkræves et afbudsgebyr på 50 % af kundens aftalte timepris.
Kunden beholder retten til at ombooke den aflyste træningssession, selvom der opkræves gebyr.
Ved akut sygdom kan TBFitness efter individuel vurdering vælge at frafalde gebyret.`],
    ['§ 7. Udeblivelse', `En træningssession betragtes som udeblivelse, hvis kunden ikke møder op og ikke har meldt afbud, eller hvis kunden er forsinket 30 minutter eller mere.
Ved udeblivelse opkræves et udeblivelsesgebyr svarende til 50 % af kundens aftalte timepris.
Kunden beholder retten til at ombooke den ikke-gennemførte session. Ombooking fritager ikke kunden for gebyr.
Gebyret opkræves særskilt og medfører ikke, at den allerede betalte træningstime bortfalder.
Der opkræves ikke både afbudsgebyr og udeblivelsesgebyr for samme hændelse.
Ved akut sygdom kan TBFitness efter individuel vurdering vælge at frafalde gebyret.`],
    ['§ 8. Forsinkelse', `Kunden forventes at møde til aftalt tidspunkt og skal så vidt muligt informere TBFitness, hvis kunden bliver forsinket.
Ved forsinkelse under 30 minutter forskydes sessionens start- og sluttidspunkt, hvis træneren ikke har efterfølgende aftaler, så kunden så vidt muligt modtager den fulde planlagte træningstid.
Hvis træneren har efterfølgende aftaler, kan sessionen forkortes og afsluttes på det oprindeligt aftalte sluttidspunkt.
Hvis den resterende tid ikke er tilstrækkelig til en fagligt forsvarlig session, kan træningen aflyses og ombookes. I dette tilfælde kan der opkræves afbudsgebyr efter § 6.
Ved en forkortet session betales den oprindeligt aftalte pris.
Ved forsinkelse på 30 minutter eller mere betragtes sessionen som udeblivelse efter § 7.
Hvis forsinkelsen skyldes TBFitness, har kunden ret til manglende træningstid eller erstatningsydelse uden yderligere omkostninger.`],
    ['§ 9. Sygdom hos træneren', `Hvis træneren bliver syg eller på anden måde er forhindret i at gennemføre en aftalt session, informeres kunden hurtigst muligt.
Kunden har ret til en erstatningstime uden yderligere omkostninger.
Erstatningstimen planlægges i samarbejde.
Hvis en erstatningstime ikke kan tilbydes inden for en rimelig periode, kan kunden få tilbagebetalt værdien af den manglende træningssession.
Ved længerevarende sygdom kan parterne aftale midlertidig pause eller afslutning af forløbet.`],
    ['§ 10. Sygdom eller skade hos kunden', `Hvis kunden bliver syg eller kommer til skade, kan forløbet efter aftale sættes på pause.
Pausens varighed og betalingsbetingelser aftales individuelt.
Ved godkendt pause aftales startdato, forventet varighed, håndtering af resterende træningstimer eller onlineydelser, ændring af slutdato og betalingsbetingelser skriftligt.
Træningstimer bortfalder ikke alene som følge af pausen.
Forløbet genoptages, når kunden igen kan gennemføre træningen forsvarligt, og parterne har aftalt en genoptagelsesdato.
Ved akut sygdom kan gebyrer frafalde efter individuel vurdering.`],
    ['§ 11. Betaling', `Betaling for træningsforløb og onlineforløb sker månedsvis forud i begyndelsen af hver måned.
Den månedlige pris fremgår af den individuelle forløbsaftale.
Betaling for den første måned skal ske senest ved forløbets opstart, medmindre andet er aftalt skriftligt.
Afbudsgebyrer, udeblivelsesgebyrer eller andre aftalte ydelser fremgår særskilt af kundens betalingsoversigt.
Ved manglende betaling kan TBFitness efter skriftlig orientering og en rimelig betalingsfrist sætte leveringen af træningsydelser midlertidigt på pause.
Kundens lovbestemte rettigheder ved manglende levering eller mangler påvirkes ikke.`],
    ['§ 12. Forløbets varighed og forlængelse', `Forløbet gælder i den periode, der fremgår af den individuelle forløbsaftale.
Forløbet forlænges ikke automatisk.
Ønsker kunden at fortsætte efter slutdatoen, indgås en ny aftale eller en skriftlig forlængelse.
Ændringer i pris, varighed eller indhold skal accepteres af kunden inden forlængelsen.
Kundens lovbestemte opsigelsesrettigheder begrænses ikke af den aftalte varighed.`],
    ['§ 13. Utilfredshed med træningsforløbet', `Hvis kunden oplever utilfredshed, opfordres kunden til at kontakte TBFitness hurtigst muligt.
TBFitness vil i dialog forsøge at identificere årsagen og finde en passende løsning.
Dette kan omfatte tilpasning af programmet, ændring af metode, justering af målsætninger, ændring af samarbejdsformen eller afslutning efter gældende tilbagebetalingsbetingelser.
Dialog er ikke en betingelse for at benytte tilfredshedsgarantien eller gøre lovbestemte rettigheder gældende.`],
    ['§ 14. TBFitness\' 14-dages tilfredshedsgaranti', `TBFitness tilbyder en frivillig tilfredshedsgaranti på personlige træningsforløb og onlineforløb med en varighed på én måned eller derover.
Garantien gælder i 14 kalenderdage fra det seneste tidspunkt for forløbets påbegyndelse og første aftalte betaling.
Hvis kunden inden for perioden er utilfreds, kan forløbet afsluttes og kunden kan få tilbagebetalt værdien af resterende, betalte og endnu ikke leverede ydelser.
Allerede leverede ydelser tilbagebetales ikke under garantien.
Garantien gælder kun ved oprindelig opstart og fornys ikke ved månedlig betaling.
Anmodning skal meddeles skriftligt inden udløbet.
Ved rettidig benyttelse afsluttes forløbet, og kunden frigøres fra kommende betalinger for det afsluttede forløb.
Tilbagebetaling sker senest 14 kalenderdage efter anmodningen.
Efter garantiperiodens udløb bortfalder den frivillige garanti.
Garantien begrænser ikke fortrydelsesret, opsigelsesret eller manglerettigheder.`],
    ['§ 15. Beregning af tilbagebetaling', `Tilbagebetaling under tilfredshedsgarantien sker efter samme overordnede principper for fysiske og onlineforløb.
Kunden får tilbagebetalt værdien af den del af den betalte ydelse, som endnu ikke er leveret.
For fysiske forløb beregnes tilbagebetalingen forholdsmæssigt ud fra betalte og ubrugte træningstimer.
For onlineforløb beregnes tilbagebetalingen forholdsmæssigt ud fra den resterende, betalte og endnu ikke leverede del.
Ved ensartet værdi over perioden kan beregningen baseres på resterende betalte kalenderdage.
Garantiperioden, tilbagebetalingsfristen og afslutningsbetingelserne er fælles for begge forløbstyper.`],
    ['§ 16. Lovbestemt fortrydelsesret', `Ved køb via internettet eller uden for TBFitness' faste forretningssted har kunden som udgangspunkt 14 dages fortrydelsesret fra aftalens indgåelse, medmindre lovbestemt undtagelse finder anvendelse.
Hvis kunden udtrykkeligt anmoder om opstart inden fortrydelsesfristens udløb, kan TBFitness under lovens betingelser kræve forholdsmæssig betaling for allerede leveret ydelse.
Hvis ydelsen er fuldt leveret inden fristens udløb, kan fortrydelsesretten ophøre, såfremt betingelserne er opfyldt.
Fortrydelsesret kan udøves ved en utvetydig meddelelse til pt@tbfitness.dk eller standardfortrydelsesformular.
Den lovbestemte fortrydelsesret gælder uafhængigt af den frivillige tilfredshedsgaranti.`],
    ['§ 17. Behandling af personoplysninger', `TBFitness behandler almindelige personoplysninger i det nødvendige omfang for at administrere og gennemføre kundens træningsforløb.
Dette kan omfatte navn og kontaktoplysninger, træningshistorik, målsætninger, betalingsoplysninger, træningsprogrammer og relevante træningsnoter.
Oplysningerne behandles i overensstemmelse med gældende databeskyttelseslovgivning og TBFitness' privatlivspolitik.`],
    ['§ 18. Særskilt samtykke til behandling af helbredsoplysninger', `TBFitness kan med kundens udtrykkelige samtykke registrere relevante helbredsoplysninger til planlægning, tilpasning og sikker gennemførelse af forløbet.
Oplysningerne kan omfatte tidligere og nuværende skader, relevante sygdomme, fysiske begrænsninger, relevant medicin, kropsmålinger og andre oplysninger, der afslører kundens helbredstilstand.
Oplysningerne kan opbevares på kundens adgangsbeskyttede profil samt i trænerens sikrede digitale eller fysiske noter.
Oplysningerne må ikke offentliggøres eller anvendes til markedsføring på baggrund af dette samtykke.
Adgang begrænses til autoriserede personer og relevante databehandlere.
Kunden kan til enhver tid tilbagekalde samtykket.
Ved tilbagekaldelse ophører den behandling, der er baseret på samtykket, medmindre andet lovligt grundlag gør fortsat behandling nødvendig eller tilladt.
Hvis kunden ikke giver samtykke, vurderes det individuelt, om træningen kan gennemføres forsvarligt uden registrering.
Særskilt samtykke kræves for behandling af relevante helbredsoplysninger.`],
    ['§ 19. Samtykke til billeder og videoer', `Billeder og videoer, hvor kunden kan identificeres, må kun anvendes til markedsføring, hvis kunden har givet særskilt frivilligt samtykke.
Samtykket kan omfatte TBFitness' hjemmeside, organiske sociale medier, betalte digitale annoncer og trykt markedsføringsmateriale.
Kunden informeres om konkret materiale, formål, platforme og anvendelsesperiode inden samtykket afgives.
Før- og efterbilleder, kundeudtalelser og materiale, der afslører følsomme helbredsoplysninger, kræver særskilt stillingtagen og relevant samtykke.
Samtykket er frivilligt og påvirker ikke mulighed for at deltage i et forløb.
Kunden kan tilbagekalde samtykket uden gebyr.
Ved tilbagekaldelse ophører fremtidig anvendelse, og TBFitness fjerner materialet fra egne platforme i det omfang, det er muligt og påkrævet.
Tilbagekaldelse påvirker ikke lovligheden af tidligere behandling.`],
    ['§ 20. Kunder under 18 år', `Kunder under 18 år må ikke påbegynde et forløb, før en forældremyndighedsindehaver eller anden juridisk berettiget værge har accepteret aftalen og givet tilladelse.
Værgen skal kunne gennemlæse aftalen inden underskrift.
Det skal fremgå, hvem der indgår aftalen og påtager sig betalingsforpligtelsen.
Træningen tilpasses kundens alder, udvikling, erfaring og forudsætninger.
Den mindreårige informeres på alderssvarende og forståelig vis.
Helbredssamtykke og billedsamtykke håndteres særskilt under hensyntagen til alder, modenhed og gældende lovgivning.
Den mindreåriges modstand mod billedanvendelse respekteres.`],
    ['§ 21. Accept og digital underskrift', `Ved digital underskrift bekræfter kunden eller dennes juridisk berettigede værge, at aftalens betingelser er læst og forstået, at kunden er bekendt med naturlige risici ved fysisk træning, at relevante helbredsmæssige forhold vil blive meddelt, at afbuds-, udeblivelses- og forsinkelsesbetingelser er accepteret, at betalingsbetingelserne er accepteret, at tilfredshedsgarantien er forstået, at der har været mulighed for spørgsmål, og at privatlivspolitikken er gjort tilgængelig.
Underskriften på forløbsaftalen udgør ikke i sig selv samtykke til helbredsoplysninger eller billedanvendelse.
Disse samtykker afgives særskilt.
TBFitness, indehaver Tobias Bastholm, CVR-nr. 46386167, Østre Havnevej 11c, 4300 Holbæk, e-mail pt@tbfitness.dk, telefon 61 72 25 24.
Kontraktversion: 1.2.
Dokumentet er markeret som kladde og afventer juridisk gennemgang.`],
  ] as const,
};
