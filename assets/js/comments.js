(function () {
  'use strict';

  var form = document.getElementById('comment-form');
  if (!form) return;

  var status = document.getElementById('comment-status');
  var submit = form.querySelector('button[type="submit"]');
  var endpoint = 'https://api.web3forms.com/submit';

  function setStatus(message, kind) {
    if (!status) return;
    status.textContent = message;
    status.className = 'comment-status' + (kind ? ' is-' + kind : '');
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault();

    var comment = (form.elements.comment && form.elements.comment.value || '').trim();
    var email = (form.elements.email && form.elements.email.value || '').trim();
    var visibilityInput = form.querySelector('input[name="visibility"]:checked');
    var visibility = visibilityInput ? visibilityInput.value : 'private';

    if (!comment) {
      setStatus(form.dataset.error, 'error');
      form.elements.comment.focus();
      return;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setStatus(form.dataset.error, 'error');
      form.elements.email.focus();
      return;
    }

    var botcheck = form.querySelector('input[name="botcheck"]');

    if (submit) submit.disabled = true;
    setStatus('', '');

    try {
      var payload = {
        access_key: form.dataset.key,
        subject:
          '[Blog] Comentário ' +
          (visibility === 'public' ? form.dataset.publicLabel : form.dataset.privateLabel) +
          ' em ' +
          form.dataset.postTitle,
        from_name: 'Comentários do blog',
        email: email,
        message: comment,
        visibility: visibility === 'public' ? form.dataset.publicLabel : form.dataset.privateLabel,
        post: form.dataset.postTitle,
        post_url: form.dataset.postUrl,
        botcheck: botcheck && botcheck.checked ? 'bot' : '',
      };

      var response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload),
      });

      var data = {};
      try {
        data = await response.json();
      } catch (e) {
        data = {};
      }

      if (!response.ok || data.success === false) {
        throw new Error('send failed');
      }

      form.reset();
      setStatus(form.dataset.success, 'success');
    } catch (error) {
      setStatus(form.dataset.error, 'error');
    } finally {
      if (submit) submit.disabled = false;
    }
  });
})();
