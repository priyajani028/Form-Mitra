# Papers: what each one is, where to get it, and what can be brought instead

Checked on 9 Dec 2026 from public sources; the papers that ended a form were checked again on 12 Dec 2026 (see "Proof that stands in" below). Official AMC and SMC pages are used where they exist. Elsewhere, reputable national lists (UIDAI, India Post, myScheme) and well-known guides are used. **A paper gets an alternative only when a source lists one.** The app's texts still say that the counter has the final word, because rules differ by office and change over time.

## Alternatives the app offers, by form

| Form | Paper | Alternatives offered | Source basis |
|---|---|---|---|
| Birth certificate: name correction | Old birth certificate | none: it is the record being corrected | AMC FAQ (Births and Deaths): corrections are made at the Birth/Death department head office |
| | Child's Aadhaar (proof of the correct spelling) | School leaving certificate; child's passport | Gujarat High Court name-correction petitions cite Aadhaar, school leaving certificate and passport as supporting records |
| | Parent's photo ID | Voter ID; driving licence; passport; Aadhaar | UIDAI and India Post proof-of-identity lists |
| Birth certificate: add name | Old birth certificate | none | as above |
| | Parent's photo ID | Voter ID; driving licence; passport; Aadhaar | as above |
| Birth certificate copy | Aadhaar (applicant's ID) | Voter ID; driving licence; passport | UIDAI and India Post proof-of-identity lists |
| Death certificate copy | Aadhaar (applicant's ID) | Voter ID; driving licence; passport | as above |
| Income certificate | Aadhaar (the applicant's name) | Voter ID; PAN card; passport; driving licence | IndiaFilings Gujarat guide: "Identity Proof (Anyone is mandatory)": election card, PAN card, passport; a Digital Gujarat summary adds driving licence and government photo ID |
| | Address proof (electricity bill) | Ration card; water bill (recent); bank passbook with address | Gujarat income-certificate guides (services.india.gov.in, IndiaFilings, Testbook) |
| | Income proof (salary slip) | Income tax return; employer's certificate; self-declaration (no fixed income, daily wage) | same guides |
| Marriage registration | IDs of bride and groom | Voter ID; driving licence; passport | general identity lists; Gujarat marriage-registration guides |
| | Age proof (birth certificate) | School leaving certificate; passport | Gujarat marriage-registration guides (BankBazaar, IndiaFilings, court-marriage guides) |
| | Wedding invitation | Marriage affidavit (stamp paper, notarised, both names, date and place) | Gujarat Registration of Marriages Rules 2006, rule 4(3)(c): "marriage invitation card, if any", other documents at the Registrar's discretion; Vadodara Municipal Corporation marriage registration: a notarised affidavit on stamp paper stating the place and date when there is no card |
| Non-availability certificate | Aadhaar (applicant's ID) | Voter ID; driving licence; passport | identity lists |
| | Proof of birth or death (school leaving certificate) | none offered (see below) | Gujarat NABC procedure: medical records and school records are accepted evidence |
| | Affidavit | none: the affidavit itself is required | same procedure |
| Property name transfer | Property tax bill | Latest paid tax receipt | AMC property tax FAQ ("previous owner's latest paid bill") |
| | Sale deed | Index copy (Index-2); city survey copy (pol or gamtal property) | AMC property tax FAQ: "Registered sale deed / copy of index or copy of city survey in case of pol/gamtal" |
| | Aadhaar (new owner's ID) | Voter ID; driving licence; passport | identity lists |
| Property tax payment | Property tax bill | Latest paid tax receipt (the period to pay is asked as the person's choice) | SMC e-pay FAQ: payment needs only a valid tenement number; AMC property tax FAQ: "previous owner's latest paid bill" |
| Shop registration (Gumasta) | Aadhaar of the owner | Voter ID; driving licence; passport | SMC Shops and Establishment help PDF lists no identity paper at all; Ahmedabad guides: "Aadhar card, PAN card, voter ID, or any other valid ID of the owner" (PAN is already its own paper here) |
| | PAN | none: listed as required | same |
| | Proof of the shop's place (rent agreement) | Property tax bill (own premises); sale deed (own premises); electricity bill of the premises | SMC Shops and Establishment help PDF (property tax bill, ownership proof); Ahmedabad guides (lease deed, ownership papers, tax receipt, utility bill) |
| Water or drainage connection | Property tax bill | Latest paid tax receipt | AMC property tax FAQ |
| | Sale deed (ownership) | Index copy (Index-2); city survey copy | AMC property tax FAQ |
| | Licensed plumber's form | none: it must come from a licensed plumber | SMC forms 2250 (drainage) and 297 (water): the licensed plumber's name, licence and counter-signature are part of the application |
| Old-age pension and welfare | Aadhaar | none: needed for payment into the bank | myScheme (NSAP-IGNOAPS); Aadhaar Act section 7 notifications (see below) |
| | Age proof (birth certificate) | School leaving certificate; voter ID (election card) | Gujarat Vrudh Sahay list (birth certificate, school leaving certificate, election card); NSAP Guidelines 2014, para 3.1.3 (birth or school certificate; else ration card and EPIC; else a government Medical Officer's age certificate) |
| | Bank passbook | Post office passbook | NSAP lists "Bank pass book or Post office passbook" |

Optional papers (an old copy, a cremation receipt, an earlier tax receipt) get no alternatives: they only help.

## Not offered, because the form reads a value from the paper

When a form's question reads a value from a paper (the field's `where` in `skills/*.json`), a paper brought in its place must
show that value too: Mitra then asks the question from that paper, with its picture and the spot marked. A kind a source lists
that does not show it is not offered for that form, with one exception: a value that is the person's own choice rather than a
fact the paper proves (the period of tax to pay, with a receipt in place of the bill) is asked with no picture (`choice` in
`where.alts`). Without the paper or one of the alternatives left, the form cannot be done here: Mitra says at the papers step
which proof is needed, and offers the desk helper (the counter can still decide).

| Form | Paper | Listed by a source, not offered | The value it does not show |
|---|---|---|---|
| Non-availability certificate | Proof of birth or death | Hospital record of the birth | The person's name (a birth record names the mother, not the child: the Gujarat NABC page accepts it only when it "has the child and parents name"), and for a death it is no proof at all. Asked: name, date, place, a parent's name |
| Non-availability certificate | Proof of birth or death | Affidavit from the parents or relatives | It is not a paper from that time, and the form already asks for the affidavit as a paper of its own |
| Old-age pension and welfare | Age proof | Medical certificate of age | A date of birth: it gives an estimated age only. Asked: date of birth |
| Old-age pension and welfare | Age proof | Ration card | No source shows that it gives a date of birth; NSAP lists it only when no birth or school certificate exists |
| Marriage registration | Wedding invitation | Wedding photo | None of the names, the date or the place |

## Proof that stands in (checked again on 12 Dec 2026)

The rule: a paper whose values could just be said (a date of birth, a tax period, the names on a wedding card) does not end the
form if another paper proves the same thing; Mitra asks for one. Only when none is listed, or each one is refused, does the
form end, and then Mitra and the stop card say which proof is needed ("This form needs proof of the marriage: the wedding
invitation card or a paper listed in its place. Without it the form cannot be filled."). The `proveKey` of each paper the
form cannot be done without names that proof.

| Form | Paper (values read from it) | Decision | Source and reason |
|---|---|---|---|
| Birth certificate: add name | Old certificate (registration number, date of birth) | None: ends with "proof of the birth registration" | The certificate is itself the extract of the birth register. No source lists another paper with the registration number; SMC and AMC enter or correct the name against the registered record, and a copy of a registered certificate is issued at the civic centre (birth certificate copy form) |
| Birth certificate: name correction | Old certificate (registration number, date of birth) | None: ends with "proof of the birth registration" | as above |
| Income certificate | Aadhaar (applicant's name) | Added: voter ID, PAN card, passport, driving licence | Any one identity proof is accepted (IndiaFilings; Digital Gujarat summary). All four show the name. The Digital Gujarat service pages could not be read (under construction): guide-level source, so the text ends with "the counter decides" |
| Marriage registration | Wedding invitation (both names, date, place) | Added: marriage affidavit (new kind, sample picture) | Rules 2006 rule 4(3)(c) makes the card "if any"; Vadodara Municipal Corporation lists a notarised affidavit on stamp paper with the place and date when there is no card. Signed by both, it shows both names, the date and the place. A photo shows none of them: not offered. A priest's or hall's certificate is listed by no official source: not offered |
| Non-availability certificate | Proof of birth or death (name, date, place, a parent's name) | None: ends with "proof of the birth or death" | Wikiprocedure (Gujarat NABC) lists hospital, medical and school records, and an affidavit. The school leaving certificate is the paper itself; the hospital record and the affidavit are not offered (table above). No official AMC or SMC list was found |
| Property tax payment | Property tax bill (tenement number, owner, ward, period) | Added: latest paid tax receipt | SMC e-pay FAQ: "Online payment can be made by any citizen having valid tenement number of the property"; the receipt shows the tenement number, the owner and the zone and ward. **Asked with no picture:** the period to pay, which is the person's own choice, not a fact the bill proves (the receipt shows the period already paid). Where AMC receipts show the ward was not confirmed by a source |
| Shop registration (Gumasta) | Owner's Aadhaar (owner's name) | Added: voter ID, driving licence, passport | SMC's official help PDF lists no identity paper; Ahmedabad guides take any valid photo ID of the owner. PAN is not offered for it, as the PAN card is already a separate paper of this form |
| Water or drainage connection | Licensed plumber's form (connection kind, plumber's name) | None: ends with "proof of a licensed plumber's plan" | SMC forms 2250 and 297: the licensed plumber names himself, signs and gives his licence number; nothing else can show it |
| Old-age pension and welfare | Aadhaar (applicant's name) | None: ends with "proof of who you are" | NSAP Guidelines 2014 para 5.2.12 say no one is denied for lack of Aadhaar, but the Aadhaar Act section 7 notifications take another photo ID only **together with** the Aadhaar enrolment slip: two papers, not one in its place. The texts say to apply for Aadhaar and ask the employee with the slip and a photo ID |
| Old-age pension and welfare | Age proof (date of birth) | Kept: school leaving certificate, voter ID | NSAP Guidelines 2014 para 3.1.3; the medical certificate and the ration card stay out (table above) |

## What each paper kind is and where it is obtained (for the what/where texts)

- **Birth certificate**: issued by the municipal Births and Deaths registrar where the birth was registered. In Ahmedabad, corrections go to the Birth/Death department head office (Aarogya Bhavan), and a correction is allowed only once (AMC, July 2024).
- **Aadhaar / e-Aadhaar**: UIDAI. An Aadhaar centre enrols and updates it, and e-Aadhaar can be downloaded with the linked mobile number.
- **Voter ID (election card)**: Election Commission, through the electoral registration office or the voter portal.
- **Driving licence**: the RTO.
- **Passport**: a Passport Seva Kendra.
- **PAN card**: Income Tax Department, through authorised PAN centres. It proves identity, not address.
- **Ration card**: the taluka or zonal supply office (Mamlatdar). It is accepted for identity and address.
- **Electricity or water bill**: the electricity company, or the municipal water department. It should be recent.
- **Bank or post office passbook**: the person's bank branch or post office.
- **Income tax return**: the copy of the return filed with the Income Tax Department.
- **Employer's certificate**: a letter from the employer stating the salary.
- **Self-declaration of income**: a signed statement by the applicant, for people with no fixed income. The form is available at the Jan Seva Kendra.
- **School leaving certificate**: the last school attended. It shows the name, the date of birth and the parents' names.
- **Hospital record of the birth**: the hospital or nursing home where the child was born.
- **Medical certificate of age**: a government doctor or a medical board.
- **Marriage affidavit**: written on stamp paper, signed by both spouses before a notary, with both names and the date and place of the wedding.
- **Property tax bill / tax receipt**: the municipal property tax department or the ward civic centre. The paid receipt is also available from the online payment.
- **Sale deed / Index copy (Index-2)**: the sub-registrar office where the deed was registered.
- **City survey copy**: the city survey office, for pol or gamtal property.
- **Affidavit**: written on stamp paper and signed before a notary.
- **Licensed plumber's form**: a plumber licensed by the municipal corporation.

## Sources

- AMC, Births and Deaths FAQ: https://www.ahmedabadcity.gov.in/Images/FrequentlyAskedQuestionsRBD.pdf
- AMC one-time correction rule (DeshGujarat, Jul 2024): https://deshgujarat.com/2024/07/23/amc-to-allow-only-one-time-change-in-birth-certificates/
- AMC, Property Tax FAQ: https://ahmedabadcity.gov.in/Images/Property_Tax_FAQ_updated.pdf
- SMC, Shops and Establishment help: https://suratmunicipal.gov.in/mmgy/Content/help/ShopsAndEstablishment.pdf
- Gujarat income certificate (National Government Services Portal): https://services.india.gov.in/service/detail/income-certificate-gujarat-1
- Gujarat income certificate guides: https://www.indiafilings.com/learn/gujarat-income-certificate, https://testbook.com/articles/income-certificate-gujarat
- Marriage registration in Gujarat: https://www.bankbazaar.com/govt-utility/marriage-certificate-in-gujarat.html, https://www.indiafilings.com/learn/gujarat-marriage-certificate
- Non-availability of birth certificate, Gujarat: https://wikiprocedure.com/index.php/Gujarat_-_Obtain_Non_Availability_of_Birth_Certificate_(NABC)
- NSAP old-age pension (myScheme): https://myscheme.gov.in/schemes/nsap-ignoaps
- Gujarat old-age pension (Vrudh Sahay) guide: https://www.citizennest.com/guide/gj-old-age-pension
- Gujarat Registration of Marriages Rules 2006, rule 4 (as quoted): https://www.lawyersclubindia.com/forum/urgent-please-procedure-of-civil-marriage-in-india-38167.asp
- Vadodara Municipal Corporation, online marriage registration: https://vmc.gov.in/onlinemarrreg/GenerateToken.aspx
- eNagar 2.0, marriage registration: https://enagar2.gujarat.gov.in/enagarcms/marriage-registration
- SMC e-pay FAQ (property tax by tenement number): https://www.suratmunicipal.gov.in/epay/ePayFAQ.aspx
- SMC new drainage and water connection forms: https://www.suratmunicipal.gov.in/Content/Documents/Onlineforms/2250_NewDrainageConnection.pdf, https://www.suratmunicipal.gov.in/Content/Documents/Onlineforms/297_NewWaterConnection.pdf
- SMC births and deaths (name entry): https://www.suratmunicipal.gov.in/departments/birthdeathregistration
- NSAP Guidelines 2014 (copy): https://ssepd.odisha.gov.in/sites/default/files/2024-04/Guideline%20on%20National%20Social%20Assistance%20Programme%20-%20NSAP.pdf
- UIDAI, Aadhaar Act section 7 notifications and template: https://www.uidai.gov.in/images/resource/section7GoInotifications.pdf, https://uidai.gov.in/images/Template_for_section_7_notification.docx
- Proof of identity and address lists: https://www.indiapost.gov.in/VAS/DOP_PDFFiles/form/docs_id_address_eng.pdf, https://www.dpse.goa.gov.in/list-of-Supporting-Document-for-Aadhaar-Enrolment-and-Update.pdf

Where a source is a guide rather than the office itself, the app's text keeps a short "the counter decides" note.
