# TBFitness – Booking & Contract Management System

## 1. Projektbeskrivelse

Jeg ønsker at udvikle et komplet booking-, forløbs- og kontraktsystem til min eksisterende hjemmeside, TBFitness.dk.

Hjemmesiden er udviklet i Angular og anvender Firebase som backend og database.

Systemet skal integreres med hjemmesidens eksisterende authentication, kundeprofiler, administrationspanel, services og visuelle identitet.

Inden implementeringen påbegyndes, skal du analysere:

- Eksisterende Angular-version og projektarkitektur.
- Komponenter og services.
- Routing og Route Guards.
- Firebase-konfiguration.
- Authentication.
- Databasestruktur.
- Security Rules.
- Administrationspanel.
- Eksisterende kundeprofiler.
- Eksisterende services.
- Eksisterende design og styling.

Genbrug eksisterende kode og funktionalitet, hvor det giver mening. Undgå unødvendig duplikering og ændring af fungerende funktioner.

Alle brugerrettede tekster skal være på dansk. Tekniske navne, interfaces, funktioner og variabler skal som udgangspunkt være på engelsk.

## 2. Overordnede krav

Systemet skal indeholde:

- Booking af services.
- Bookingkalender.
- Administration af tilgængelighed.
- Integration med Google Kalender.
- Administration af træningsforløb.
- Administration af inkluderede træningstimer.
- Forløbsaftaler og samtykkeerklæringer.
- Digital underskrift.
- Værgesamtykke.
- Bookingbekræftelser.
- Kundens bookingoversigt.
- Aflysning og ombooking.
- Administrationspanel.
- Manuel betalingsregistrering.
- Administration af gebyrer.
- Administration af tilbagebetalinger.
- PDF-generering.
- E-mailnotifikationer.
- Kontrakthistorik.
- Sikker adgangskontrol.

Systemet skal være modulært, skalerbart og forberedt til fremtidige udvidelser.

## 3. Systemets grundstruktur

Systemet skal skelne mellem følgende objekter:

**Service**

En ydelse, som kunden kan vælge og booke.

**Training Program**

Et samlet træningsforløb med en bestemt varighed, pris, kontrakt og eventuelt inkluderede træningstimer.

**Booking**

En enkelt træningstime eller aftale med en bestemt dato og et bestemt tidspunkt.

**Contract**

En individuel, versionsstyret forløbsaftale mellem kunden og TBFitness.

**Consent**

Et særskilt registreret samtykke, som kan administreres og eventuelt tilbagekaldes.

**Payment**

En registrering af en betaling, der foretages manuelt uden for hjemmesiden.

**Fee**

Et afbuds- eller udeblivelsesgebyr, der tilføjes kundens kommende månedlige betaling.

Disse objekter skal være separate, men have relationer til hinanden.

En kunde har eksempelvis ét træningsforløb med én underskrevet kontrakt og flere individuelle træningsbookinger.

## 4. Authentication

Kun autentificerede brugere må kunne gennemføre en booking.

Hvis kunden ikke er logget ind, skal vedkommende have mulighed for at logge ind eller oprette en konto.

Efter succesfuldt login skal kunden automatisk returneres til den relevante side i bookingprocessen.

Genbrug den eksisterende Firebase Authentication.

Kundeoplysninger skal automatisk hentes fra brugerens profil.

Inden digital underskrift skal systemet kontrollere, at kundens e-mailadresse er bekræftet, og at underskriveren er autentificeret.

Anvend om nødvendigt genbekræftelse af brugerens identitet inden underskrift.

## 5. Bookingflow for nye kunder

Bookingprocessen skal være opdelt i følgende trin:

1. Vælg service.
2. Vælg dato og tidspunkt.
3. Gennemgå bookingoplysninger.
4. Læs forløbsaftale.
5. Angiv relevante samtykker.
6. Underskriv kontrakt digitalt.
7. Bekræft booking.
8. Vis bookingkvittering.

Der skal være en tydelig progress indicator.

Kunden skal kunne gå tilbage til tidligere trin uden at miste sine valg.

En booking skal automatisk bekræftes, når alle nødvendige betingelser er gennemført og valideret.

Der skal ikke kræves manuel godkendelse fra administratoren.

Hvis der mangler en nødvendig værgeunderskrift eller en sikkerhedsmæssig afklaring, skal bookingen dog forblive afventende, indtil dette er håndteret.

## 6. Bookingflow for eksisterende kunder

Hvis en kunde allerede har et aktivt træningsforløb, skal kunden kunne booke efterfølgende træningstimer uden at underskrive forløbsaftalen igen.

Systemet skal kontrollere:

- Om kunden har et aktivt forløb.
- Om der findes en gyldig underskrevet kontrakt.
- Om kunden har tilstrækkelige træningstimer til rådighed.
- Om forløbet er sat på pause.
- Om det ønskede tidspunkt er ledigt.
- Om eventuelle øvrige betingelser er opfyldt.

Bookingprocessen for eksisterende kunder skal være:

1. Vælg aktivt træningsforløb.
2. Vælg dato og tidspunkt.
3. Gennemgå bookingoplysninger.
4. Bekræft booking.
5. Vis bookingkvittering.

Kunden skal ikke gentage kontraktunderskrivelsen eller afgive de samme samtykker ved hver træningstime.

## 7. Services

Services skal hentes dynamisk fra den eksisterende database.

Administratoren skal kunne oprette og redigere følgende oplysninger:

- Service ID.
- Navn.
- Beskrivelse.
- Pris.
- Sessionens varighed.
- Forløbets varighed.
- Antal inkluderede træningstimer.
- Servicetype.
- Betalingstype.
- Lokation.
- Billede.
- Aktiv eller inaktiv status.
- Krav om kontrakt.
- Relevant kontraktskabelon.
- Krav om tidsbestilling.
- Relevante gebyrregler.
- Månedlig eller enkeltstående betaling.

Forløb på mindst én måned skal anvende TBFitness' forløbsaftale og samtykkeerklæring.

Enkeltstående ydelser skal kun kræve kontrakt, hvis administratoren har konfigureret det.

Onlineforløb og fysiske forløb skal kunne administreres særskilt.

Services, der ikke kræver en konkret aftale, skal kunne springe valget af dato og tidspunkt over.

## 8. Længere træningsforløb

Når kunden vælger et træningsforløb med en varighed på eksempelvis én, tre eller seks måneder, skal kunden kun booke den første træningstime ved oprettelse af forløbet.

Efterfølgende træningstimer bookes løbende fra kundens profil.

Kunden skal ikke vælge alle træningstider på forhånd.

Et aktivt forløb skal kunne indeholde:

- Forløbs-ID.
- Kunde-ID.
- Service-ID.
- Kontrakt-ID.
- Startdato.
- Slutdato.
- Månedlig pris.
- Samlet pris.
- Antal inkluderede træningstimer.
- Antal betalte træningstimer.
- Antal reserverede træningstimer.
- Antal gennemførte træningstimer.
- Antal resterende træningstimer.
- Betalingsoversigt.
- Tilfredshedsgarantiens status.
- Forløbets status.

Mulige forløbsstatusser:

- pending
- active
- paused
- completed
- cancelled

Træningstimer må ikke automatisk udløbe efter en opdigtet tidsfrist.

Administratoren skal kunne håndtere resterende timer manuelt efter de gældende aftaler.

## 9. Administration af træningstimer

Udvikl et system til administration af kundens træningstimer.

Træningstimer skal kunne have følgende status:

- available
- reserved
- completed

Når en kunde booker en træningstime, skal én tilgængelig træningstime reserveres.

Når træningen er gennemført, skal træningstimen markeres som gennemført.

Ved aflysning eller udeblivelse skal den reserverede træningstime frigives og igen være tilgængelig.

En kunde mister ikke en træningstime som følge af afbud eller udeblivelse. Eventuelle gebyrer registreres separat.

Forebyg, at kunden booker flere inkluderede timer, end vedkommende har til rådighed.

Administratoren skal kunne tilføje træningstimer manuelt med en begrundelse, og ændringen skal gemmes i historikken.

Kundens betalinger og rettigheder til træningstimer skal registreres separat. Aktivér ikke automatisk et bestemt antal nye månedlige træningstimer uden en konfigureret forretningsregel.

## 10. Kalender og tilgængelighed

Opret et responsivt kalendersystem.

Kunden skal kunne se:

- Ledige datoer.
- Ledige tidspunkter.
- Sessionens forventede sluttid.
- Eventuel lokation.

Tilgængeligheden skal baseres på:

- Trænerens arbejdstider.
- Eksisterende bookinger.
- Manuel blokering af datoer.
- Ferie og fridage.
- Pauser mellem bookinger.
- Den valgte services varighed.
- Optagede perioder i Google Kalender.

Brug tidszonen Europe/Copenhagen ved visning og relevante tidsberegninger.

Gem tidsstempler entydigt.

Tidligere datoer og optagede tidspunkter må ikke kunne vælges.

Implementér midlertidige reservationer af valgte tidspunkter, mens kunden gennemfører bookingflowet.

Reservér eksempelvis et tidspunkt i 15 minutter, men gør reservationens varighed konfigurerbar.

Reservationen skal udløbe automatisk, hvis den ikke gennemføres.

Kontrollér ledigheden atomisk på backend, inden bookingen endeligt bekræftes.

Forebyg både identiske og overlappende bookinger.

## 11. Integration med Google Kalender

Bookingsystemet skal integreres med min Google Kalender.

Administratoren skal kunne konfigurere forbindelsen til Google Kalender fra administrationspanelet.

Integrationen skal understøtte:

- Sikker autorisation af kalenderforbindelsen.
- Læsning af optagede perioder.
- Oprettelse af kalenderbegivenheder ved nye bookinger.
- Opdatering af kalenderbegivenheder ved ombooking.
- Sletning eller annullering af relevante kalenderbegivenheder ved aflysning.
- Visning af synkroniseringsstatus.
- Håndtering af forbindelsesfejl.
- Mulighed for at genoprette kalenderforbindelsen.

Manuelle aftaler oprettet i Google Kalender skal kunne blokere tilsvarende tider i bookingsystemet.

Firebase skal være den autoritative datakilde for bookinger, mens Google Kalender anvendes som supplerende kalender og kilde til optagede perioder.

Undgå dobbeltregistreringer ved at gemme Google Calendar Event ID på den tilknyttede booking.

Anvend en separat kalender til TBFitness-bookinger, hvis dette er hensigtsmæssigt.

OAuth-tokens og andre hemmeligheder skal opbevares sikkert på backend og må aldrig være tilgængelige i Angular-frontend.

Anvend mindst mulige nødvendige tilladelser.

Google Kalender-begivenheder må ikke indeholde helbredsoplysninger, samtykkestatus eller kontraktindhold.

Hvis integrationen ikke kan kontrollere et tidspunkts tilgængelighed, skal systemet undlade at bekræfte en potentielt overlappende booking og vise en passende fejlmeddelelse.

Implementér en procedure til at håndtere konflikter, hvis en ekstern kalenderaftale oprettes samtidig med en booking.

Fejl ved oprettelse af en kalenderbegivenhed efter en gennemført booking må ikke medføre dobbeltbooking. Registrér fejlen og gør synkronisering mulig igen.

Gennemgå den officielle Google Calendar API-dokumentation, inden integrationen implementeres.

## 12. Gennemgang af booking

Inden underskrift og bekræftelse skal følgende vises:

- Kundens navn.
- Valgt service.
- Dato.
- Starttidspunkt.
- Sluttidspunkt.
- Sessionens varighed.
- Lokation.
- Forløbets varighed.
- Antal inkluderede træningstimer.
- Månedlig pris.
- Samlet pris.
- Betalingsbetingelser.
- Relevante afbudsregler.
- Tilfredshedsgaranti, hvis relevant.

Kunden skal kunne gå tilbage og ændre sine valg.

Priser og serviceoplysninger skal hentes og valideres på backend.

Gem den accepterede pris og servicebeskrivelse som et snapshot på bookingen og forløbet.

## 13. Forløbsaftale og samtykkeerklæring

Integrér TBFitness' eksisterende forløbsaftale og samtykkeerklæring version 1.2.

Dokumentet består af 21 paragraffer.

Brug den vedhæftede kontrakt som autoritativ kilde. Du må ikke forkorte, omskrive eller opfinde juridiske bestemmelser.

Hvis kontraktfilen ikke er tilgængelig i projektet, skal du bede mig om den, inden den implementeres.

Opret et versionsstyret system til kontraktskabeloner.

Kontrakter skal automatisk udfyldes med:

- Kundens fulde navn.
- Fødselsdato.
- E-mail.
- Telefonnummer.
- Valgt træningsforløb.
- Antal træningstimer.
- Månedlig pris.
- Samlet pris.
- Startdato.
- Slutdato.
- Kontraktversion.
- TBFitness' virksomhedsoplysninger.

Kunden skal kunne læse hele kontrakten på hjemmesiden og downloade en PDF-kopi.

Den nuværende kontrakt afventer juridisk gennemgang. Hold den som kladde eller testversion, indtil jeg godkender aktivering til produktionsbrug.

## 14. Digital underskrift

Kunden skal underskrive ved hjælp af sit fulde navn og sin bekræftede e-mailidentitet.

Underskriftsprocessen skal være:

1. Kunden gennemlæser kontrakten.
2. Kunden accepterer kontrakten aktivt.
3. Kunden tager særskilt stilling til relevante samtykker.
4. Kunden indtaster sit fulde navn.
5. Systemet kontrollerer kundens bekræftede e-mailidentitet.
6. Kunden trykker på knappen "Underskriv aftale og bekræft booking".
7. Backend validerer og registrerer underskriften.
8. Systemet arkiverer den accepterede kontrakt og genererer en PDF.

Der skal ikke implementeres håndtegnet underskrift eller MitID i første version.

Systemet skal gemme:

- Contract ID.
- User ID.
- Booking ID.
- Training Program ID.
- Underskriverens fulde navn.
- Bekræftet e-mailadresse.
- Servergenereret dato og tidspunkt.
- Authentication-metode.
- Kontraktversion.
- Præcis kopi af det accepterede kontraktindhold.
- SHA-256-hash af det accepterede dokument.
- Individuelt registrerede samtykker.
- Underskriftsstatus.
- Underskrifts- og hændelseshistorik.

Underskrevne kontrakter skal beskyttes mod efterfølgende almindelig redigering.

Underskriften skal ikke kunne registreres flere gange ved gentagne klik eller identiske requests.

## 15. Samtykker

Samtykker skal registreres separat fra kontraktaccepten.

Implementér særskilte funktioner til:

- Udtrykkeligt samtykke til helbredsoplysninger.
- Samtykke til billeder og videoer.
- Værgesamtykke.
- Eventuel anmodning om opstart inden udløbet af den lovbestemte fortrydelsesfrist.

Samtykkefelter må aldrig være forudafkrydsede.

Markedsføringssamtykke skal være frivilligt og må ikke blokere en booking.

Samtykke til billeder og videoer skal kunne knyttes til konkrete materialer, formål og platforme.

Kunder skal kunne se og tilbagekalde relevante samtykker fra deres profil.

Tilbagekaldelse skal registreres med dato og tidspunkt uden at ændre den historiske kontrakt.

Ved manglende eller tilbagekaldt helbredssamtykke skal der være en særskilt proces, hvor træneren vurderer, om forløbet kan gennemføres forsvarligt uden registrering af helbredsoplysninger.

## 16. Kunder under 18 år

Brug kundens fødselsdato til at kontrollere, om kunden er under 18 år.

Ved mindreårige kunder skal der indhentes oplysninger om en juridisk berettiget værge.

Indhent:

- Værgens fulde navn.
- E-mailadresse.
- Telefonnummer.
- Relation til kunden.
- Erklæring om ret til at indgå aftalen.
- Oplysning om, hvem der påtager sig betalingsforpligtelsen.

Send værgen et separat, sikkert underskriftslink.

Værgen skal autentificeres og have bekræftet sin egen e-mailidentitet.

Værgen skal gennemlæse aftalen og indtaste sit fulde navn som underskrift.

Bookingen skal have status "Afventer værgeunderskrift", indtil nødvendige betingelser er gennemført.

Ved endelig bekræftelse skal tidspunktets ledighed kontrolleres igen.

## 17. Bookingbekræftelse

Bookinger skal automatisk bekræftes, når de relevante krav er opfyldt.

Kontrollér som minimum:

- Brugerens authentication.
- Servicens gyldighed.
- Tidspunktets ledighed.
- Kontraktens status, hvis den er påkrævet.
- Eventuel værgeunderskrift.
- Tilgængelige træningstimer.
- Aktive forløbsbetingelser.

Der skal ikke være en almindelig manuel godkendelsesproces.

Betaling foretages uden for hjemmesiden og skal ikke være et obligatorisk onlinebetalingstrin i bookingflowet.

Bookingstatus og betalingsstatus skal holdes adskilt.

Vis aldrig en bekræftet booking som betalt, medmindre betaling faktisk er registreret.

## 18. Bookingkvittering

Efter succesfuld booking skal kunden sendes til en afsluttende bekræftelsesside.

Overskriften skal være:

"Din booking er bekræftet!"

Vis følgende oplysninger:

- Bookingreference.
- Kundens navn.
- Service.
- Dato.
- Start- og sluttidspunkt.
- Lokation.
- Trænerens navn.
- Forløbets varighed.
- Månedlig eller enkeltstående pris.
- Betalingsstatus.
- Bookingstatus.
- Kontraktstatus.
- Resterende træningstimer, hvis relevant.
- Afbuds- og ombookingsbetingelser.
- Kontaktoplysninger til TBFitness.

Tilføj følgende knapper:

- Se min booking.
- Download forløbsaftale.
- Tilføj til kalender.
- Tilbage til forsiden.

Knappen "Se min booking" skal åbne den konkrete booking på kundens profil.

Knappen "Tilbage til forsiden" skal navigere til hjemmesidens almindelige forside.

Send automatisk en bookingbekræftelse via e-mail.

Kvitteringen skal være en bookingbekræftelse og må ikke fremstilles som en betalingskvittering, hvis betaling ikke er registreret.

## 19. Kundens profil

Tilføj eller integrér følgende sektioner på kundens eksisterende profil:

- Mine bookinger.
- Mine træningsforløb.
- Mine kontrakter.
- Mine samtykker.
- Mine betalinger.
- Mine gebyrer.

Under "Mine bookinger" skal kunden kunne se:

- Kommende bookinger.
- Tidligere bookinger.
- Aflyste bookinger.
- Bookinger, der afventer en nødvendig betingelse.

Under "Mine træningsforløb" skal kunden kunne se:

- Aktive forløb.
- Forløbets startdato og slutdato.
- Inkluderede træningstimer.
- Resterende træningstimer.
- Gennemførte træningstimer.
- Månedlig pris.
- Betalingsstatus.
- Kontraktstatus.
- Tilfredshedsgarantiens status.

Tilføj en tydelig handling med teksten "Book næste træningstime".

## 20. Bookingdetaljer

Opret en individuel bookingdetaljeside.

Vis:

- Bookingreference.
- Service.
- Dato.
- Tidspunkt.
- Træningens varighed.
- Lokation.
- Træner.
- Pris.
- Afbudsregler.
- Bookingstatus.
- Betalingsstatus.
- Tilknyttet forløb.
- Tilknyttet kontrakt.
- Eventuelle gebyrer.
- Ombookingshistorik.

Tilføj følgende handlinger, når de er relevante:

- Aflys booking.
- Ombook booking.
- Download kontrakt.
- Tilføj til kalender.
- Kontakt TBFitness.
- Tilbage til mine bookinger.
- Tilbage til forsiden.

Deaktivér handlinger, der ikke er relevante for bookingens aktuelle status.

## 21. Afbud

Anvend følgende regler fra TBFitness' forløbsaftale:

**Afbud mindst 24 timer før træning**

- Intet afbudsgebyr.
- Kunden beholder sin træningstime.
- Tidspunktet frigives.

**Afbud mindre end 24 timer før træning**

- Afbudsgebyr på 50 % af kundens aftalte timepris.
- Kunden beholder sin træningstime.
- Gebyret tilføjes næste månedlige betaling.

Når kunden forsøger at aflyse, skal systemet beregne og vise eventuelt gebyr inden endelig bekræftelse.

Brug backendens server-tidspunkt til den endelige beregning.

Kunden skal aktivt bekræfte aflysningen.

Ved akut sygdom kan kunden anmode om fritagelse fra gebyret.

Administratoren skal kunne godkende og registrere dette.

Aflysning af en enkelt træningstime må ikke afslutte kundens samlede træningsforløb.

## 22. Udeblivelse og forsinkelse

Administratoren skal kunne registrere udeblivelse og forsinkelse på en booking.

Ved udeblivelse eller forsinkelse på 30 minutter eller mere opkræves et gebyr på 50 % af kundens aftalte timepris.

Kunden skal fortsat beholde træningstimen og have mulighed for at ombooke den.

Ved forsinkelse under 30 minutter skal administratoren kunne vælge mellem:

- Forskyd træningen.
- Forkort træningen.
- Aflys træningen.

Ved nødvendig aflysning kan der registreres et afbudsgebyr efter kontraktens betingelser.

Ved forkortet træning kan administratoren markere træningstimen som gennemført med den relevante begrundelse.

Administratoren skal kunne frafalde gebyret ved akut sygdom.

Der må aldrig registreres både afbudsgebyr og udeblivelsesgebyr for samme bookinghændelse.

## 23. Ombooking

Kunden skal kunne ombooke eksisterende træningstimer.

Vis en kalender med ledige datoer og tidspunkter.

Kunden skal kunne:

1. Vælge en ny dato.
2. Vælge et nyt tidspunkt.
3. Se eventuelt gebyr.
4. Bekræfte ombookingen.

Anvend afbudsreglerne, hvis ombookingen medfører afbud til den oprindelige tid mindre end 24 timer før.

Behold det oprindelige tidspunkt, indtil det nye tidspunkt er kontrolleret og reserveret.

Opdatér bookingen atomisk.

Opdatér den tilhørende begivenhed i Google Kalender.

Bevar ombookingshistorikken.

Send en bekræftelse til kunden.

Ved almindelig ombooking af en træningstime inden for et aktivt forløb skal kunden ikke underskrive en ny kontrakt.

## 24. Betaling

Der skal ikke implementeres onlinebetaling i bookingsystemet.

Alle betalinger foretages manuelt uden for hjemmesiden.

Der må ikke integreres Stripe, MobilePay, betalingskort eller andre betalingsløsninger i denne version.

Systemet skal i stedet fungere som en administrativ betalingsoversigt.

Administratoren skal kunne registrere:

- Kunde.
- Forløb.
- Betalingsperiode.
- Grundbeløb.
- Eventuelle gebyrer.
- Eventuelle justeringer.
- Samlet beløb.
- Betalt beløb.
- Betalingsstatus.
- Betalingsdato.
- Eventuel betalingsreference.
- Interne noter.

Mulige betalingsstatusser:

- pending
- partially_paid
- paid
- overdue
- cancelled
- refunded

Markér kun en betaling som betalt, når administratoren har registreret den.

Betaling for træningsforløb sker månedsvis forud i begyndelsen af måneden.

Der må ikke fastsættes en præcis månedlig betalingsdato uden min godkendelse.

Kunden skal kunne se sin betalingsoversigt, men må ikke selv ændre betalingsstatus.

## 25. Gebyrer og næste månedlige betaling

Når et afbuds- eller udeblivelsesgebyr oprettes, skal det registreres som en separat betalingspost.

Hvert gebyr skal indeholde:

- Fee ID.
- Customer ID.
- Booking ID.
- Training Program ID.
- Gebyrtype.
- Oprindelig timepris.
- Gebyrprocent.
- Gebyrbeløb.
- Oprettelsesdato.
- Begrundelse.
- Betalingsstatus.
- Reference til den kommende månedlige betaling.

Gebyrer skal automatisk kunne tilknyttes næste relevante månedlige betalingsoversigt.

Eksempel:

Månedlig betaling: 2.400 kr.

Afbudsgebyr: 300 kr.

Udeblivelsesgebyr: 300 kr.

Samlet næste betaling: 3.000 kr.

Kunden skal kunne se, hvilke bookinger gebyrerne vedrører.

Administratoren skal kunne:

- Se gebyrer.
- Registrere gebyrer.
- Frafalde gebyrer.
- Korrigere fejl.
- Tilknytte gebyrer til en månedlig betaling.
- Markere gebyrer som betalt sammen med betalingen.

Et gebyr må ikke medregnes flere gange.

Hvis kunden ikke har en kommende månedlig betaling, eksempelvis fordi forløbet afsluttes, skal gebyret placeres på en særskilt oversigt til manuel håndtering. Du må ikke opfinde en ny betalingsfrist.

Alle ændringer og frafald skal logges med administratorens identitet, tidspunkt og begrundelse.

## 26. Tilfredshedsgaranti

Implementér TBFitness' 14-dages tilfredshedsgaranti.

Garantien begynder, når forløbet er påbegyndt, og den første aftalte betaling er gennemført.

Hvis disse tidspunkter er forskellige, anvendes det seneste tidspunkt.

Registrér faktisk opstart og betaling som separate hændelser.

Garantien gælder i 14 kalenderdage.

Den fornys ikke ved hver månedlig betaling.

Ved rettidig anmodning skal kunden kunne anmode om tilbagebetaling for den resterende betalte del af forløbet, som endnu ikke er leveret.

For fysiske træningsforløb beregnes tilbagebetalingen forholdsmæssigt ud fra resterende betalte træningstimer.

For onlineforløb beregnes tilbagebetalingen ud fra den resterende betalte ydelse og den aftalte beregningsmetode.

Ved onlineydelser med ensartet værdi over en periode kan beregningen baseres på resterende kalenderdage.

Tilbagebetaling sker manuelt uden for hjemmesiden.

Systemet skal registrere:

- Anmodningens dato.
- Anmodningens begrundelse.
- Garantistatus.
- Forventet tilbagebetalingsbeløb.
- Endeligt tilbagebetalingsbeløb.
- Tilbagebetalingsfrist.
- Status.
- Faktisk tilbagebetalingsdato.
- Administratorens behandling.

Tilbagebetalingsfristen skal være senest 14 kalenderdage efter anmodningen.

Vis særskilt, at garantien ikke begrænser kundens lovbestemte fortrydelsesret eller andre rettigheder.

## 27. Pause og sygdom

Administratoren skal kunne sætte et træningsforløb på pause.

Registrér:

- Pausens startdato.
- Forventet slutdato.
- Begrundelse.
- Individuelt aftalte betalingsbetingelser.
- Håndtering af resterende træningstimer.
- Eventuel ændring af forløbets slutdato.

Ved en pause skal almindelig booking kunne begrænses.

Der må ikke automatisk ændres eller opkræves betaling uden den aftalte betalingsregel.

Hvis træneren bliver syg, skal administratoren kunne aflyse en booking uden gebyr for kunden og tilbyde en erstatningstime.

En træneraflyst booking skal ikke registreres som gennemført træning.

## 28. Forlængelse af træningsforløb

Træningsforløb må aldrig forlænges automatisk.

Administratoren skal kunne forlænge et eksisterende træningsforløb manuelt.

Ved forlængelse skal administratoren kunne vælge:

- Ny slutdato.
- Ny pris, hvis relevant.
- Nye træningstimer.
- Ændrede betalingsbetingelser.
- Om en ny kontrakt eller et tillæg skal underskrives.

Opret et felt svarende til requiresNewContract.

Hvis administratoren vælger, at en ny kontrakt er påkrævet, skal kunden gennemlæse og underskrive den, inden forlængelsen træder i kraft.

Hvis administratoren vælger, at en ny kontrakt ikke er påkrævet, skal kundens accept af forlængelsen og dens konkrete vilkår stadig dokumenteres.

Væsentlige ændringer af aftalens vilkår må ikke aktiveres uden kundens accept.

Tidligere underskrevne kontrakter må aldrig overskrives.

Gem forlængelseshistorikken.

## 29. Administrationspanel

Integrér følgende sektioner i det eksisterende administrationspanel:

**Dashboard**

- Dagens bookinger.
- Kommende bookinger.
- Aktive kunder.
- Aktive træningsforløb.
- Afventende kontrakter.
- Afventende værgeunderskrifter.
- Ikke-registrerede eller udestående betalinger.
- Gebyrer.
- Tilbagebetalingsanmodninger.
- Kalenderens synkroniseringsstatus.

**Kalender**

- Dagsvisning.
- Ugevisning.
- Månedsvisning.
- Opret manuel booking.
- Flyt booking.
- Aflys booking.
- Blokér tidspunkt.
- Registrér ferie.
- Google Kalender-integration.

**Services**

- Opret.
- Redigér.
- Deaktivér.
- Administrér priser.
- Administrér varighed.
- Administrér kontraktkrav.

**Kunder**

- Kundeprofil.
- Bookinger.
- Forløb.
- Resterende træningstimer.
- Betalinger.
- Gebyrer.
- Kontrakter.
- Samtykkestatus.

**Kontrakter**

- Versionsstyring.
- Kontraktskabeloner.
- Underskrevne aftaler.
- Afventende aftaler.
- Værgesamtykker.
- Download PDF.
- Kontrakthistorik.

**Betalinger og gebyrer**

- Manuel betalingsregistrering.
- Månedlige betalingsoversigter.
- Gebyrregistrering.
- Frafald af gebyr.
- Historik.
- Tilbagebetalinger.

**Træningsforløb**

- Opret forløb.
- Sæt forløb på pause.
- Genoptag forløb.
- Forlæng forløb.
- Afslut forløb.
- Administrér træningstimer.
- Vælg kontraktkrav.

## 30. Bookingstatusser

Brug en tydelig booking state machine med kontrollerede statusovergange.

Foreslåede statusser:

- pending
- awaiting_contract
- awaiting_guardian
- confirmed
- completed
- cancelled
- no_show
- expired

Ombooking skal registreres som en hændelse i historikken. En aktiv, ombooket aftale kan fortsat have status confirmed.

Definér, hvilke statusændringer kunder og administratorer kan foretage.

Kun backend må gennemføre kritiske statusændringer.

Forløbsstatus, bookingstatus, betalingsstatus og kontraktstatus må ikke blandes sammen i samme felt.

## 31. Firebase-databasestruktur

Analysér og genbrug først den eksisterende databasestruktur.

Hvis Cloud Firestore anvendes, kan følgende collections anvendes eller tilpasses:

- users
- services
- bookings
- bookingReservations
- bookingEvents
- availability
- blockedPeriods
- trainingPrograms
- sessionCredits
- contracts
- contractTemplates
- contractSignatures
- contractInvitations
- contractEvents
- consents
- payments
- fees
- refundRequests
- programExtensions
- calendarEvents
- notifications

Opret TypeScript-interfaces og relevante services.

Brug stabile ID'er og tydelige relationer mellem collections.

Gem monetære beløb som heltal i øre.

Anvend servergenererede tidsstempler til kritiske hændelser.

Undgå unødvendig duplikering og omfattende ændringer i eksisterende data.

Udarbejd en sikker migrationsstrategi, hvis eksisterende datamodeller skal ændres.

## 32. Backend og Cloud Functions

Kritisk forretningslogik skal udføres og valideres på backend.

Opret eller genbrug funktioner svarende til:

- getAvailableSlots()
- reserveBookingSlot()
- releaseBookingReservation()
- createBooking()
- confirmBooking()
- cancelBooking()
- rescheduleBooking()
- completeBooking()
- registerNoShow()
- registerLateArrival()
- createTrainingProgram()
- pauseTrainingProgram()
- resumeTrainingProgram()
- extendTrainingProgram()
- createContract()
- signContract()
- generateSignedContractPDF()
- registerConsent()
- revokeConsent()
- registerPayment()
- calculateCancellationFee()
- createFee()
- waiveFee()
- attachFeesToNextPayment()
- requestRefund()
- registerRefund()
- syncGoogleCalendar()
- createGoogleCalendarEvent()
- updateGoogleCalendarEvent()
- deleteGoogleCalendarEvent()
- sendBookingConfirmation()

Tilpas funktionernes navne og struktur til projektets eksisterende arkitektur.

Alle funktioner skal kontrollere:

- Authentication.
- Brugerens rettigheder.
- Inputvalidering.
- Objektets aktuelle status.
- Relevante forretningsregler.
- Risiko for samtidige eller gentagne requests.

Anvend transaktioner og idempotency, hvor det er nødvendigt.

Google Kalender og e-mailudsendelse skal have sikker retry-håndtering, så gentagne requests ikke opretter dubletter.

## 33. PDF-generering

Generér en PDF-version, når en kontrakt er underskrevet.

PDF'en skal indeholde:

- TBFitness' logo.
- Virksomhedsoplysninger.
- Alle kontraktparagraffer.
- Kundens oplysninger.
- Forløbsoplysninger.
- Individuelt afgivne samtykker.
- Underskriverens fulde navn.
- Eventuel værgeunderskrift.
- Dato og klokkeslæt.
- Kontrakt-ID.
- Kontraktversion.

PDF'en skal genereres på backend og gemmes sikkert i Firebase Storage eller projektets eksisterende dokumentløsning.

Kunden og autoriserede administratorer skal kunne downloade dokumentet.

PDF'er må ikke være offentligt tilgængelige.

Der skal gemmes en hash af den færdige PDF og en præcis kopi af kontraktindholdet, som kunden accepterede.

Hvis PDF-genereringen fejler, skal systemet kunne gentage genereringen uden at registrere en ny underskrift.

## 34. E-mailnotifikationer

Forbered automatiske e-mails ved:

- Bekræftet booking.
- Aflyst booking.
- Ombooket booking.
- Afventende værgeunderskrift.
- Underskrevet kontrakt.
- Forlængelse af træningsforløb.
- Kommende træningsaftale.
- Registreret gebyr.
- Opdateret betalingsstatus.
- Tilbagebetalingsanmodning.

Genbrug eksisterende e-mailinfrastruktur.

Hvis der ikke findes en e-mailinfrastruktur, skal du præsentere en løsning og dens forventede omkostninger, inden den implementeres.

Gem udsendelsesstatus.

Undgå følsomme helbredsoplysninger i e-mails.

Kontrakter og følsomme dokumenter skal kunne tilgås via en sikker og adgangsbeskyttet funktion.

## 35. Sikkerhed og GDPR

Sikkerhed skal prioriteres i hele implementeringen.

Implementér eller opdatér:

- Firebase Authentication.
- Rollebaseret adgangskontrol.
- Angular Route Guards.
- Firestore Security Rules.
- Storage Security Rules.
- Serverbaseret validering.
- Rate limiting.
- Firebase App Check, hvor relevant.
- Sikre underskriftslinks.
- Beskyttelse mod manipulation af priser.
- Beskyttelse mod dobbeltbookinger.
- Beskyttelse mod uautoriserede underskrifter.
- Beskyttelse mod uautoriserede betalingsændringer.
- Sikker opbevaring af Google Calendar credentials.
- Procedurer for opbevaring og sletning af oplysninger.

Kunder må kun kunne tilgå deres egne oplysninger.

Værger må kun kunne tilgå de oplysninger, der er nødvendige for den konkrete aftale.

Helbredsoplysninger skal opbevares særskilt med streng adgangskontrol.

Almindelige brugere må ikke kunne ændre deres egne roller, betalingsstatus, antal træningstimer, gebyrer eller historiske kontrakter.

Undgå følsomme oplysninger i console logs, analytics og almindelige fejlbeskeder.

Security Rules skal testes med Firebase Emulator Suite.

Undersøg eksisterende databehandleraftaler, dataplacering og sikkerhedskonfiguration, før systemet aktiveres til behandling af følsomme personoplysninger.

## 36. Routing

Tilpas foreslåede routes til den eksisterende Angular-routing.

**Kunder**

- /booking
- /booking/service
- /booking/date-time
- /booking/review
- /booking/contract
- /booking/confirmation/:id
- /booking/guardian/:token
- /profile/bookings
- /profile/bookings/:id
- /profile/bookings/:id/reschedule
- /profile/programs
- /profile/programs/:id
- /profile/contracts
- /profile/contracts/:id
- /profile/consents
- /profile/payments
- /profile/fees

**Administration**

- /admin/dashboard
- /admin/calendar
- /admin/bookings
- /admin/bookings/:id
- /admin/services
- /admin/availability
- /admin/customers
- /admin/programs
- /admin/contracts
- /admin/contract-templates
- /admin/payments
- /admin/fees
- /admin/refunds
- /admin/integrations

Genbrug eksisterende layouts, guards og navigation.

## 37. Design og brugeroplevelse

Anvend TBFitness' eksisterende visuelle identitet.

Designet skal være:

- Professionelt.
- Moderne.
- Minimalistisk.
- Overskueligt.
- Brugervenligt.
- Responsivt.

Genbrug eksisterende farver, typografi, knapper, formularer og komponenter.

Bookingflowet skal være særligt nemt at gennemføre på mobiltelefoner.

Implementér relevante loading states, tomme tilstande, fejlmeddelelser og succesbeskeder.

Knapper skal deaktiveres under igangværende requests for at undgå gentagne handlinger.

Sørg for tydelig navigation, tastaturbetjening og tilgængelighed.

## 38. Test og acceptkriterier

Test følgende scenarier:

- En ny kunde opretter konto og booker et forløb.
- Kunden booker kun den første træningstime ved opstart.
- En eksisterende kunde booker næste træningstime uden ny kontrakt.
- En booking bekræftes automatisk.
- En kunde under 18 år afventer en værgeunderskrift.
- En kunde afviser markedsføringssamtykke.
- Kunden underskriver med fulde navn og bekræftet e-mail.
- En bruger med ubekræftet e-mail forsøger at underskrive.
- To kunder forsøger at booke samme tidspunkt.
- To bookinger med forskellig starttid overlapper.
- En optaget periode i Google Kalender blokerer booking.
- En kalenderbegivenhed oprettes uden dubletter.
- En ombooking opdaterer Google Kalender.
- En aflysning fjerner eller annullerer kalenderbegivenheden.
- Google Kalender-forbindelsen fejler.
- En kunde aflyser mindst 24 timer før træningen.
- En kunde aflyser mindre end 24 timer før træningen.
- En kunde aflyser præcis 24 timer før træningen.
- En kunde registreres som udeblevet.
- En træningstime frigives efter aflysning eller udeblivelse.
- Et gebyr tilføjes næste månedlige betaling.
- Et gebyr frafaldes.
- Et gebyr bliver ikke opkrævet to gange.
- En administrator registrerer en manuel betaling.
- En kunde forsøger at ændre sin egen betalingsstatus.
- Et forløb forlænges med krav om ny kontrakt.
- Et forløb forlænges uden krav om ny kontrakt.
- En tilfredshedsgaranti beregnes ud fra faktisk opstart og betaling.
- En kunde tilbagekalder et samtykke.
- En bruger forsøger at tilgå en anden kundes oplysninger.
- En kontraktskabelon ændres uden at ændre tidligere aftaler.
- PDF-generering fejler og gentages sikkert.
- En kunde forsøger at dobbeltunderskrive.
- Tider håndteres korrekt ved skift mellem sommer- og vintertid.

Implementér automatiserede tests af kritisk forretningslogik.

Kør projektets eksisterende tests, lint og build efter hver implementeringsfase.

## 39. Implementeringsrækkefølge

Implementér løsningen i følgende faser:

**Fase 1 – Analyse og arkitektur**

- Analyse af eksisterende kodebase.
- Gennemgang af datamodeller.
- Identifikation af genanvendelige komponenter.
- Teknisk implementeringsplan.
- Afklaring af nødvendige Firebase-ændringer.

**Fase 2 – Booking**

- Services.
- Tilgængelighed.
- Kalender.
- Reservationer.
- Bookingflow.
- Automatisk bookingbekræftelse.

**Fase 3 – Kontrakter**

- Kontraktskabeloner.
- Kontraktvisning.
- Digital underskrift.
- Samtykker.
- Værgeunderskrift.
- Versionsstyring.

**Fase 4 – Kundeprofil**

- Bookingkvittering.
- Mine bookinger.
- Bookingdetaljer.
- Mine træningsforløb.
- Aflysning.
- Ombooking.

**Fase 5 – Administration**

- Kalenderadministration.
- Google Kalender-integration.
- Forløbsadministration.
- Træningstimer.
- Kontraktadministration.

**Fase 6 – Betaling og gebyrer**

- Manuel betalingsregistrering.
- Månedlige betalingsoversigter.
- Afbudsgebyrer.
- Udeblivelsesgebyrer.
- Tilfredshedsgaranti.
- Tilbagebetalinger.

**Fase 7 – Automatisering**

- PDF-generering.
- E-mailnotifikationer.
- Kalenderautomatisering.
- Historik.

**Fase 8 – Afsluttende kvalitetssikring**

- Security Rules.
- Backend-validering.
- Automatiserede tests.
- Mobiloptimering.
- Fejlhåndtering.
- Dokumentation.

## 40. Udviklingsinstruktioner

- Følg projektets eksisterende Angular-version og arkitektur.
- Benyt strict TypeScript.
- Undgå any, hvor det er muligt.
- Hold frontend og kritisk forretningslogik adskilt.
- Genbrug eksisterende komponenter.
- Undgå hardcoded priser, services og kontrakter.
- Undgå unødvendig duplikering.
- Bevar eksisterende funktioner og data.
- Dokumentér nødvendige indekser og konfigurationer.
- Dokumentér nye miljøvariabler og hemmeligheder uden at inkludere deres værdier.
- Dokumentér eventuelle nye Firebase-omkostninger og tredjepartsafhængigheder.
- Foretag ikke destruktive databasemigrationer uden godkendelse.
- Foretag ikke deployment til produktion uden min godkendelse.
- Opfind ikke manglende juridiske vilkår eller forretningsregler.
- Stil spørgsmål, hvis nødvendige oplysninger mangler.

Start med at analysere den eksisterende kodebase.

Præsentér derefter:

1. En beskrivelse af projektets eksisterende arkitektur.
2. Hvilke eksisterende funktioner der kan genbruges.
3. Nødvendige komponenter og services.
4. Nødvendige databaseændringer.
5. Nødvendige backend-funktioner.
6. Nødvendige sikkerhedsændringer.
7. En konkret implementeringsplan.
8. Eventuelle omkostninger eller tekniske begrænsninger.
9. Eventuelle spørgsmål.

Afvent min godkendelse af implementeringsplanen, inden større ændringer påbegyndes.

Arbejd derefter fasevis, og dokumentér hvilke filer der er oprettet eller ændret, samt hvordan den implementerede funktionalitet kan testes.
