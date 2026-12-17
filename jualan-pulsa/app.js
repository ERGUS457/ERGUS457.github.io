(function () {
  'use strict';

  var WA_NUMBER = '6283140063145';
  var WA_DISPLAY = '0831-4006-3145';
  var WA_BASE = 'https://wa.me/' + WA_NUMBER;
  var MAX_PROOF_BYTES = 10 * 1024 * 1024;

  // Harga contoh (perkiraan). Sesuaikan dengan harga jualanmu.
  var PRICE_MAP = {
    'Pulsa Reguler': {
      '5.000': 'Rp 7.000',
      '10.000': 'Rp 12.000',
      '15.000': 'Rp 17.000',
      '20.000': 'Rp 22.000',
      '25.000': 'Rp 27.000',
      '50.000': 'Rp 52.000',
      '100.000': 'Rp 102.000'
    },
    'Paket Data': {
      '1 GB': 'Rp 10.000',
      '2 GB': 'Rp 15.000',
      '3 GB': 'Rp 20.000',
      '5 GB': 'Rp 30.000',
      '10 GB': 'Rp 50.000'
    }
  };

  var NOMINAL_BY_PRODUCT = {
    'Pulsa Reguler': ['5.000', '10.000', '15.000', '20.000', '25.000', '50.000', '100.000'],
    'Paket Data': ['1 GB', '2 GB', '3 GB', '5 GB', '10 GB']
  };

  var product = document.getElementById('product');
  var operator = document.getElementById('operator');
  var nominal = document.getElementById('nominal');
  var target = document.getElementById('target');
  var note = document.getElementById('note');
  var proof = document.getElementById('proof');
  var proofName = document.getElementById('proofName');
  var proofError = document.getElementById('proofError');
  var proofPreview = document.getElementById('proofPreview');
  var proofPreviewImg = document.getElementById('proofPreviewImg');
  var proofRemove = document.getElementById('proofRemove');
  var uploadBox = document.getElementById('uploadBox');
  var priceHint = document.getElementById('priceHint');
  var nominalHint = document.getElementById('nominalHint');
  var targetError = document.getElementById('targetError');
  var formFeedback = document.getElementById('formFeedback');
  var orderForm = document.getElementById('orderForm');
  var year = document.getElementById('year');
  var menuToggle = document.getElementById('menuToggle');
  var mobileNav = document.getElementById('mobileNav');

  var previewUrl = null;

  if (year) {
    year.textContent = new Date().getFullYear();
  }

  function fillNominal() {
    if (!product || !nominal) return;
    var options = NOMINAL_BY_PRODUCT[product.value] || NOMINAL_BY_PRODUCT['Pulsa Reguler'];
    var previous = nominal.value;
    nominal.innerHTML = '';
    options.forEach(function (value) {
      var el = document.createElement('option');
      el.value = value;
      el.textContent = value;
      nominal.appendChild(el);
    });
    if (options.indexOf(previous) !== -1) {
      nominal.value = previous;
    }
    updatePriceHint();
  }

  function updatePriceHint() {
    if (!product || !nominal || !priceHint || !nominalHint) return;
    var map = PRICE_MAP[product.value] || {};
    var price = map[nominal.value];
    if (price) {
      priceHint.textContent = price;
      nominalHint.hidden = false;
    } else {
      nominalHint.hidden = true;
    }
  }

  function normalizePhone(raw) {
    var digits = raw.replace(/\D/g, '');
    if (digits.indexOf('62') === 0) {
      digits = '0' + digits.slice(2);
    } else if (digits.indexOf('8') === 0) {
      digits = '0' + digits;
    }
    if (digits.indexOf('08') !== 0) {
      return null;
    }
    if (digits.length < 10 || digits.length > 13) {
      return null;
    }
    return digits;
  }

  function setTargetError(message) {
    if (!target || !targetError) return;
    targetError.textContent = message || '';
    if (message) {
      target.classList.add('has-error');
      target.setAttribute('aria-invalid', 'true');
    } else {
      target.classList.remove('has-error');
      target.removeAttribute('aria-invalid');
    }
  }

  function setProofError(message) {
    if (!proofError) return;
    proofError.textContent = message || '';
    if (uploadBox) {
      if (message) uploadBox.classList.add('has-error');
      else uploadBox.classList.remove('has-error');
    }
  }

  function setFeedback(message, type) {
    if (!formFeedback) return;
    formFeedback.className = 'form-feedback';
    if (!message) {
      formFeedback.textContent = '';
      return;
    }
    formFeedback.textContent = message;
    formFeedback.classList.add(type === 'success' ? 'is-success' : 'is-error');
  }

  function buildMessage(data) {
    var lines = [
      'Halo, saya mau order pulsa/paket data:',
      '',
      'Order untuk: PulsaKu (' + WA_DISPLAY + ')',
      'Produk: ' + data.product,
      'Operator: ' + data.operator,
      'Nominal: ' + data.nominal,
      'Harga perkiraan: ' + data.price,
      'Nomor tujuan: ' + data.target,
      'Bukti transfer: ' + data.proofName + ' (terlampir)'
    ];
    if (data.note) {
      lines.push('Catatan: ' + data.note);
    }
    lines.push('', 'Mohon dikonfirmasi ya. Terima kasih.');
    return lines.join('\n');
  }

  function clearPreview() {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = null;
    }
    if (proofPreviewImg) proofPreviewImg.removeAttribute('src');
    if (proofPreview) proofPreview.hidden = true;
  }

  function handleProofChange() {
    setProofError('');
    setFeedback('', '');
    clearPreview();
    var file = proof && proof.files && proof.files[0] ? proof.files[0] : null;
    if (!file) {
      if (proofName) proofName.textContent = 'Belum ada file dipilih';
      return;
    }
    if (file.type.indexOf('image/') !== 0) {
      setProofError('File harus berupa gambar (JPG atau PNG).');
      if (proof) proof.value = '';
      if (proofName) proofName.textContent = 'Belum ada file dipilih';
      return;
    }
    if (file.size > MAX_PROOF_BYTES) {
      setProofError('Ukuran gambar terlalu besar. Maksimal 10 MB.');
      if (proof) proof.value = '';
      if (proofName) proofName.textContent = 'Belum ada file dipilih';
      return;
    }
    if (proofName) proofName.textContent = file.name;
    previewUrl = URL.createObjectURL(file);
    if (proofPreviewImg) proofPreviewImg.src = previewUrl;
    if (proofPreview) proofPreview.hidden = false;
  }

  function canShareWithFile(file, message) {
    if (!navigator.canShare || !navigator.share) return false;
    try {
      return navigator.canShare({ files: [file], text: message });
    } catch (err) {
      return false;
    }
  }

  function fallbackToWhatsApp(message, file) {
    var fallbackMessage = message + '\n\nCatatan: lampirkan file ' + file.name + ' manual di chat ini.';
    var url = WA_BASE + '?text=' + encodeURIComponent(fallbackMessage);
    setFeedback('Browser tidak mendukung kirim gambar otomatis. WhatsApp dibuka — lampirkan screenshot dari galeri, lalu kirim.', 'error');
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  if (product) {
    product.addEventListener('change', function () {
      fillNominal();
      setFeedback('', '');
    });
  }

  if (nominal) {
    nominal.addEventListener('change', function () {
      updatePriceHint();
      setFeedback('', '');
    });
  }

  if (target) {
    target.addEventListener('input', function () {
      if (targetError && targetError.textContent) {
        setTargetError('');
      }
      setFeedback('', '');
    });
  }

  if (proof) {
    proof.addEventListener('change', handleProofChange);
  }

  if (proofRemove) {
    proofRemove.addEventListener('click', function () {
      if (proof) proof.value = '';
      if (proofName) proofName.textContent = 'Belum ada file dipilih';
      setProofError('');
      setFeedback('', '');
      clearPreview();
    });
  }

  if (orderForm) {
    orderForm.addEventListener('submit', function (event) {
      event.preventDefault();
      setFeedback('', '');

      var phone = normalizePhone(target ? target.value : '');
      if (!phone) {
        setTargetError('Nomor tidak valid. Gunakan nomor Indonesia, misal 081234567890.');
        if (target) target.focus();
        return;
      }
      setTargetError('');

      var file = proof && proof.files && proof.files[0] ? proof.files[0] : null;
      if (!file) {
        setProofError('Bukti transfer wajib diunggah.');
        if (uploadBox) uploadBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      if (file.type.indexOf('image/') !== 0) {
        setProofError('File harus berupa gambar (JPG atau PNG).');
        return;
      }
      if (file.size > MAX_PROOF_BYTES) {
        setProofError('Ukuran gambar terlalu besar. Maksimal 10 MB.');
        return;
      }

      var productValue = product ? product.value : 'Pulsa Reguler';
      var nominalValue = nominal ? nominal.value : '';
      var priceMap = PRICE_MAP[productValue] || {};
      var message = buildMessage({
        product: productValue,
        operator: operator ? operator.value : '-',
        nominal: nominalValue,
        price: priceMap[nominalValue] || 'menyesuaikan',
        target: phone,
        proofName: file.name,
        note: note ? note.value.trim() : ''
      });

      if (canShareWithFile(file, message)) {
        setFeedback('Membuka menu berbagi. Pilih WhatsApp, lalu kirim ke ' + WA_DISPLAY + '.', 'success');
        navigator.share({ files: [file], title: 'Order PulsaKu', text: message })
          .then(function () {
            setFeedback('Pesan dan bukti siap dikirim. Pilih chat ' + WA_DISPLAY + ' di WhatsApp, lalu tekan kirim.', 'success');
          })
          .catch(function (err) {
            if (err && err.name === 'AbortError') {
              setFeedback('Pengiriman dibatalkan. Pesan dan bukti belum terkirim.', 'error');
              return;
            }
            fallbackToWhatsApp(message, file);
          });
        return;
      }

      fallbackToWhatsApp(message, file);
    });
  }

  Array.prototype.forEach.call(document.querySelectorAll('.price-pick'), function (btn) {
    btn.addEventListener('click', function () {
      var productValue = btn.getAttribute('data-product') || 'Pulsa Reguler';
      var nominalValue = btn.getAttribute('data-nominal');
      if (product && NOMINAL_BY_PRODUCT[productValue]) {
        product.value = productValue;
        fillNominal();
      }
      if (nominal && nominalValue) {
        nominal.value = nominalValue;
        updatePriceHint();
      }
      setFeedback('', '');
      if (orderForm) {
        orderForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      if (target) {
        window.setTimeout(function () { target.focus(); }, 500);
      }
    });
  });

  // Mobile menu
  function setMenu(open) {
    if (!menuToggle || !mobileNav) return;
    menuToggle.classList.toggle('is-open', open);
    menuToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    menuToggle.setAttribute('aria-label', open ? 'Tutup menu' : 'Buka menu');
    mobileNav.classList.toggle('is-open', open);
    document.body.classList.toggle('nav-open', open);
  }

  if (menuToggle && mobileNav) {
    menuToggle.addEventListener('click', function () {
      var isOpen = menuToggle.getAttribute('aria-expanded') === 'true';
      setMenu(!isOpen);
    });

    Array.prototype.forEach.call(mobileNav.querySelectorAll('a'), function (link) {
      link.addEventListener('click', function () { setMenu(false); });
    });

    window.addEventListener('resize', function () {
      if (window.innerWidth > 820) setMenu(false);
    });
  }

  fillNominal();
})();
