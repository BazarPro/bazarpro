//! SEPA credit transfers as a file for the organizer's online banking (#421): checking IBANs
//! and building `pain.001.001.09`, the format the German banks take (DFÜ-Abkommen, Anlage 3).

use std::collections::HashMap;
use std::fmt::Write;
use std::sync::LazyLock;

use chrono::{DateTime, NaiveDate, Utc};
use rust_decimal::Decimal;
use unicode_normalization::UnicodeNormalization;
use unicode_normalization::char::is_combining_mark;

use crate::mail::escape_html;

/// Country → length of its IBANs, for every country that takes part in SEPA. The app reads
/// the same file (src/shared/iban.ts).
static IBAN_LENGTHS: LazyLock<HashMap<String, usize>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../src/shared/ibanLengths.json"))
        .expect("ibanLengths.json is valid JSON")
});

/// `Max70Text` of a name, `Max140Text` of the purpose
pub const MAX_NAME: usize = 70;
const MAX_PURPOSE: usize = 140;

/// "de89 3704 …" as "DE893704…"; None when country, length or check digits are wrong.
pub fn parse_iban(text: &str) -> Option<String> {
    let iban: String = text
        .chars()
        .filter(|c| !c.is_whitespace())
        .map(|c| c.to_ascii_uppercase())
        .collect();
    if !iban.is_ascii() || iban.len() < 4 {
        return None;
    }
    let shape = iban.chars().all(|c| c.is_ascii_alphanumeric())
        && iban[2..4].chars().all(|c| c.is_ascii_digit());
    (shape && IBAN_LENGTHS.get(&iban[..2]) == Some(&iban.len()) && remainder(&iban) == 1)
        .then_some(iban)
}

/// ISO 7064 mod 97-10: the first four characters go to the end, letters count from 10 on.
fn remainder(iban: &str) -> u32 {
    iban[4..]
        .chars()
        .chain(iban[..4].chars())
        .fold(0, |rest, c| {
            let value = c.to_digit(36).unwrap_or_default();
            (rest * if value > 9 { 100 } else { 10 } + value) % 97
        })
}

/// "DE•• •••• 3000": enough to recognize one's own account, useless to others.
pub fn mask_iban(iban: &str) -> String {
    let end = iban.len().saturating_sub(4);
    format!("{}•• •••• {}", &iban[..iban.len().min(2)], &iban[end..])
}

/// The text in the letters every bank takes (a–z, digits, `/-?:().,'+` and space), at most
/// `max` of them: "Müller & Söhne" is "Mueller + Soehne".
pub fn sepa_text(text: &str, max: usize) -> String {
    let mut plain = String::new();
    // Composed first, so an umlaut typed as two characters is one, too
    for c in text.nfc() {
        match c {
            'ä' => plain.push_str("ae"),
            'ö' => plain.push_str("oe"),
            'ü' => plain.push_str("ue"),
            'Ä' => plain.push_str("Ae"),
            'Ö' => plain.push_str("Oe"),
            'Ü' => plain.push_str("Ue"),
            'ß' => plain.push_str("ss"),
            'ẞ' => plain.push_str("SS"),
            'æ' => plain.push_str("ae"),
            'Æ' => plain.push_str("Ae"),
            'œ' => plain.push_str("oe"),
            'Œ' => plain.push_str("Oe"),
            'þ' => plain.push_str("th"),
            'Þ' => plain.push_str("Th"),
            'ø' => plain.push('o'),
            'Ø' => plain.push('O'),
            'ł' => plain.push('l'),
            'Ł' => plain.push('L'),
            'đ' | 'ð' => plain.push('d'),
            'Đ' | 'Ð' => plain.push('D'),
            'ı' => plain.push('i'),
            '&' => plain.push('+'),
            '‘' | '’' | '´' | '`' => plain.push('\''),
            '–' | '—' | '_' => plain.push('-'),
            _ => plain.extend(c.nfd().filter(|c| !is_combining_mark(*c))),
        }
    }
    let allowed: String = plain
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || "/-?:().,'+".contains(c) {
                c
            } else {
                ' '
            }
        })
        .collect();
    let mut words = allowed.split_whitespace().collect::<Vec<_>>().join(" ");
    // Banks refuse a field with a slash at either end or two in a row
    while words.contains("//") {
        words = words.replace("//", "/");
    }
    let cut: String = words
        .trim_start_matches(['/', ' '])
        .chars()
        .take(max)
        .collect();
    cut.trim_end_matches(['/', ' ']).to_owned()
}

/// Whose account: the holder as typed and the IBAN without spaces.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct Account {
    pub holder: String,
    pub iban: String,
}

pub struct Payment {
    /// At most 35 characters, unique in the file; shows on both statements
    pub reference: String,
    pub to: Account,
    pub amount: Decimal,
    pub purpose: String,
}

pub struct CreditTransfer {
    /// At most 35 characters, never used twice
    pub message_id: String,
    pub created_at: DateTime<Utc>,
    /// The bank takes its next banking day when this one is none
    pub execution_date: NaiveDate,
    pub from: Account,
    pub payments: Vec<Payment>,
}

impl CreditTransfer {
    pub fn total(&self) -> Decimal {
        self.payments.iter().map(|payment| payment.amount).sum()
    }

    /// The file as `pain.001.001.09`. BICs are not needed within SEPA ("IBAN only").
    pub fn to_xml(&self) -> String {
        let count = self.payments.len();
        let total = format!("{:.2}", self.total());
        let payer = element_text(&self.from.holder, MAX_NAME);
        let message = escape_html(&self.message_id);
        let mut xml = format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09">
  <CstmrCdtTrfInitn>
    <GrpHdr>
      <MsgId>{message}</MsgId>
      <CreDtTm>{created}</CreDtTm>
      <NbOfTxs>{count}</NbOfTxs>
      <CtrlSum>{total}</CtrlSum>
      <InitgPty>
        <Nm>{payer}</Nm>
      </InitgPty>
    </GrpHdr>
    <PmtInf>
      <PmtInfId>{message}</PmtInfId>
      <PmtMtd>TRF</PmtMtd>
      <BtchBookg>true</BtchBookg>
      <NbOfTxs>{count}</NbOfTxs>
      <CtrlSum>{total}</CtrlSum>
      <PmtTpInf>
        <SvcLvl>
          <Cd>SEPA</Cd>
        </SvcLvl>
      </PmtTpInf>
      <ReqdExctnDt>
        <Dt>{date}</Dt>
      </ReqdExctnDt>
      <Dbtr>
        <Nm>{payer}</Nm>
      </Dbtr>
      <DbtrAcct>
        <Id>
          <IBAN>{iban}</IBAN>
        </Id>
      </DbtrAcct>
      <DbtrAgt>
        <FinInstnId>
          <Othr>
            <Id>NOTPROVIDED</Id>
          </Othr>
        </FinInstnId>
      </DbtrAgt>
      <ChrgBr>SLEV</ChrgBr>
"#,
            created = self.created_at.format("%Y-%m-%dT%H:%M:%SZ"),
            date = self.execution_date.format("%Y-%m-%d"),
            iban = escape_html(&self.from.iban),
        );
        for payment in &self.payments {
            write!(
                xml,
                r#"      <CdtTrfTxInf>
        <PmtId>
          <EndToEndId>{reference}</EndToEndId>
        </PmtId>
        <Amt>
          <InstdAmt Ccy="EUR">{amount:.2}</InstdAmt>
        </Amt>
        <Cdtr>
          <Nm>{name}</Nm>
        </Cdtr>
        <CdtrAcct>
          <Id>
            <IBAN>{iban}</IBAN>
          </Id>
        </CdtrAcct>
        <RmtInf>
          <Ustrd>{purpose}</Ustrd>
        </RmtInf>
      </CdtTrfTxInf>
"#,
                reference = escape_html(&payment.reference),
                amount = payment.amount,
                name = element_text(&payment.to.holder, MAX_NAME),
                iban = escape_html(&payment.to.iban),
                purpose = element_text(&payment.purpose, MAX_PURPOSE),
            )
            .expect("writing to a string");
        }
        xml.push_str("    </PmtInf>\n  </CstmrCdtTrfInitn>\n</Document>\n");
        xml
    }
}

fn element_text(text: &str, max: usize) -> String {
    escape_html(&sepa_text(text, max))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ibans_are_checked_with_country_length_and_check_digits() {
        assert_eq!(
            parse_iban(" de89 3704 0044 0532 0130 00 ").as_deref(),
            Some("DE89370400440532013000")
        );
        for valid in [
            "AT611904300234573201",
            "CH9300762011623852957",
            "NL91ABNA0417164300",
            "FR1420041010050500013M02606",
            "MT84MALT011000012345MTLCAST001S",
        ] {
            assert_eq!(parse_iban(valid).as_deref(), Some(valid));
        }
        for wrong in [
            "",
            "DE",
            "DE89370400440532013001",  // check digits
            "DE98370400440532013000",  // digits swapped
            "DE8937040044053201300",   // too short
            "DE893704004405320130000", // too long
            "US89370400440532013000",  // not in SEPA
            "DE8937040044053201300ü",
            "ÄÖ89370400440532013000",
        ] {
            assert_eq!(parse_iban(wrong), None, "{wrong}");
        }
    }

    #[test]
    fn a_masked_iban_shows_only_country_and_end() {
        assert_eq!(mask_iban("DE89370400440532013000"), "DE•• •••• 3000");
    }

    #[test]
    fn texts_keep_to_the_letters_every_bank_takes() {
        assert_eq!(sepa_text("Müller & Söhne", 70), "Mueller + Soehne");
        assert_eq!(sepa_text("Zoë  Łukasz-Çelik", 70), "Zoe Lukasz-Celik");
        // Typed as u and a combining diaeresis
        assert_eq!(sepa_text("Mu\u{308}ller", 70), "Mueller");
        assert_eq!(sepa_text("<b>\"Basar\"</b>", 70), "b Basar /b");
        assert_eq!(sepa_text("//a//b/", 70), "a/b");
        assert_eq!(sepa_text("Ünal", 1), "U");
        assert_eq!(sepa_text("Иван", 70), "");
    }

    /// The expected file was checked against the official schema pain.001.001.09.xsd. The
    /// schema itself is not in this repository (its license does not clearly allow it): after
    /// a change here, check the new file again, e.g. with `xmllint --schema`.
    #[test]
    fn the_file_is_the_one_checked_against_the_schema() {
        let account = |holder: &str, iban: &str| Account {
            holder: holder.to_owned(),
            iban: iban.to_owned(),
        };
        let file = CreditTransfer {
            message_id: "BP20261018160000A1B2C3D4".to_owned(),
            created_at: "2026-10-18T16:00:00Z".parse().unwrap(),
            execution_date: "2026-10-18".parse().unwrap(),
            from: account("Förderverein & Freunde e. V.", "DE02120300000000202051"),
            payments: vec![
                Payment {
                    reference: "BPA1B2C3D4-NR1".to_owned(),
                    to: account("Jörg Müller", "DE89370400440532013000"),
                    amount: Decimal::new(45, 0),
                    purpose: "Auszahlung Verkäufer Nr. 1, Basar „Süd“".to_owned(),
                },
                Payment {
                    reference: "BPA1B2C3D4-NR12".to_owned(),
                    to: account(&"Lange-Namen ".repeat(9), "AT611904300234573201"),
                    amount: Decimal::new(1111, 2),
                    purpose: "Sehr langer Titel ".repeat(12),
                },
            ],
        };
        assert_eq!(file.total(), Decimal::new(5611, 2));
        assert_eq!(file.to_xml(), include_str!("sepa_example.xml"));
    }
}
