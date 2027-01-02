type Agreement = { privacy: boolean; terms: boolean };

export function agreementFields({
  agreed,
  setAgreed,
}: {
  agreed: Agreement;
  setAgreed: (value: Agreement) => void;
}) {
  return (
    <div className="tp-register-agree">
      <label>
        <input
          type="checkbox"
          checked={agreed.privacy}
          onChange={(e) => setAgreed({ ...agreed, privacy: e.target.checked })}
        />
        <span>
          我已阅读并同意{" "}
          <a href="/privacy" target="_blank">
            隐私政策
          </a>
        </span>
      </label>
      <label>
        <input
          type="checkbox"
          checked={agreed.terms}
          onChange={(e) => setAgreed({ ...agreed, terms: e.target.checked })}
        />
        <span>
          我已阅读并同意{" "}
          <a href="/terms" target="_blank">
            服务条款
          </a>
        </span>
      </label>
    </div>
  );
}
