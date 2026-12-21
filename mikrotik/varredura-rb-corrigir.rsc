# =====================================================================
#  VARREDURA GERAL DA RB (MODO CORRIGIR)  -  funciona em RouterOS 6 e 7, qualquer modelo
#
#  O que faz: le tudo da RB (internet, links, rotas, NAT, portas, cabos,
#  tuneis, PPPoE, DHCP, log de erros, seguranca, saude) e no fim mostra a
#  lista de PROBLEMAS, cada um com o comando para corrigir.
#
#  ESTA VERSAO JA CORRIGE o que e seguro: liga o relogio (NTP), cria o NAT que
#  falta no link reserva, liga o teste de gateway nas rotas, poe keepalive nos
#  tuneis e aumenta o log. Cada mudanca aparece com ">> CORRIGIDO".
#  O que e mexer na troca de links (rotas recursivas) ela so mostra o
#  comando pronto: confira e cole voce, porque derruba a internet se
#  estiver errado.
#
#  Como usar (jeito mais facil, a RB precisa de internet):
#   No terminal da RB (Winbox > New Terminal) cole estas 2 linhas:
#   /tool fetch url="https://raw.githubusercontent.com/silveriofbarreto-byte/SILVERIO-FERREIRA-BARRETO/main/mikrotik/varredura-rb.rsc" dst-path=varredura-rb.rsc
#   /import file-name=varredura-rb.rsc
#
#  Sem internet na RB: no Winbox abra Files, arraste este arquivo para la
#  e rode  /import file-name=varredura-rb.rsc
#
#  Para JA CORRIGIR o que e seguro, use o outro arquivo, varredura-rb-corrigir.rsc
#  (troque o nome nas 2 linhas acima).
# =====================================================================
{
:local corrigir "sim"

:global vrN 0
:global vrL ""
:global vrP do={
  :global vrN; :global vrL
  :set vrN ($vrN + 1)
  :set vrL ($vrL . "\n" . $vrN . ") [" . $1 . "] " . $2)
  :if ([:len $3] > 0) do={:set vrL ($vrL . "\n     Como corrigir: " . $3)}
  :put ("   [" . $1 . "] " . $2)
}
:global vrP
:local ok do={:put ("   [ok] " . $1)}
:local fix ($corrigir = "sim")
:local pg do={
  :local n 0
  :do {:local f [:parse (":local c 0; :foreach x in=[/ping " . $1 . " count=" . $2 . " interval=300ms as-value] do={:if ([:len (\$x->\"ttl\")] > 0 && [:len (\$x->\"status\")] = 0) do={:set c (\$c + 1)}}; :return \$c")]; :set n [$f]} on-error={:do {:set n [/ping $1 count=$2 interval=300ms]} on-error={}}
  :return $n
}

:local ver [/system resource get version]
:local v7 ([:pick $ver 0 1] = "7")
:put ""
:put "================ VARREDURA DA RB ================"
:put ("RB: " . [/system identity get name] . "  |  modelo: " . [/system resource get board-name] . "  |  RouterOS " . $ver)
:put ("Ligada ha: " . [/system resource get uptime] . "  |  modo corrigir: " . $corrigir)

# ---------------------------------------------------------------- SAUDE
:put ""
:put "--- 1. SAUDE DA RB ---"
:local cpu [/system resource get cpu-load]
:if ($cpu >= 85) do={$vrP "GRAVE" ("Processador em " . $cpu . "%. A RB pode travar e derrubar link.") "Veja o que pesa em /tool profile. Muita regra de firewall, fila ou conexao e o mais comum."} else={$ok ("Processador " . $cpu . "%")}
:local mt [/system resource get total-memory]
:local ml [/system resource get free-memory]
:local mp (($mt - $ml) * 100 / $mt)
:if ($mp >= 90) do={$vrP "GRAVE" ("Memoria " . $mp . "% usada.") "Reinicie em horario calmo e confira scripts/filas que crescem sem parar."} else={$ok ("Memoria " . $mp . "% usada")}
:do {
  :local ht [/system resource get total-hdd-space]
  :local hl [/system resource get free-hdd-space]
  :if ($hl < ($ht / 10)) do={$vrP "ATENCAO" "Pouco espaco no disco da RB (menos de 10% livre)." "Apague backups e arquivos velhos em Files."} else={$ok "Espaco em disco"}
} on-error={}
:local temp ""
:do {:local f [:parse ":return [/system health get temperature]"]; :set temp [$f]} on-error={}
:if ([:len $temp] = 0) do={:do {:local f [:parse ":return [/system health get [find name=\"temperature\"] value]"]; :set temp [$f]} on-error={}}
:if ([:len $temp] = 0) do={:do {:local f [:parse ":return [/system health get [find name=\"cpu-temperature\"] value]"]; :set temp [$f]} on-error={}}
:if ([:len $temp] > 0) do={:if ([:tonum $temp] >= 70) do={$vrP "GRAVE" ("Temperatura " . $temp . " C.") "Ventilacao do rack, poeira, cooler. Acima de 70 C a RB reinicia sozinha."} else={$ok ("Temperatura " . $temp . " C")}}
:local volt ""
:do {:local f [:parse ":return [/system health get voltage]"]; :set volt [$f]} on-error={}
:if ([:len $volt] = 0) do={:do {:local f [:parse ":return [/system health get [find name=\"voltage\"] value]"]; :set volt [$f]} on-error={}}
:if ([:len $volt] > 0) do={:put ("   [info] Tensao " . $volt . " V (fonte de 24 V abaixo de 22 V indica fonte fraca)")}
:do {
  :local fc [/system routerboard get current-firmware]
  :local fu [/system routerboard get upgrade-firmware]
  :if ($fc != $fu) do={$vrP "ATENCAO" ("Firmware da placa (" . $fc . ") diferente do RouterOS (" . $fu . ").") "/system routerboard upgrade  e depois reinicie em horario calmo."} else={$ok "Firmware da placa igual ao RouterOS"}
} on-error={}
:local trava [:len [/log find where message~"kernel failure|watchdog|out of memory"]]
:if ($trava > 0) do={$vrP "GRAVE" ("O log tem " . $trava . " registro(s) de TRAVAMENTO da RB (kernel failure / watchdog / memoria).") ("Veja: /log print where message~\"kernel|watchdog|memory\"  e atualize o RouterOS.")}
:local reb [:len [/log find where message~"router rebooted"]]
:if ($reb >= 3) do={$vrP "ATENCAO" ("A RB reiniciou " . $reb . " vezes (registradas no log). Pode ser falta de energia ou fonte ruim.") "Confira nobreak e fonte."}

# ---------------------------------------------------------------- RELOGIO
:put ""
:put "--- 2. RELOGIO ---"
:local ntp "no"
:do {:set ntp [:tostr [/system ntp client get enabled]]} on-error={}
:if ($ntp != "true" && $ntp != "yes") do={
  :if ($fix) do={
    :do {/system clock set time-zone-autodetect=no time-zone-name=America/Sao_Paulo} on-error={:do {/system clock set time-zone-name=America/Sao_Paulo} on-error={}}
    :do {:local f [:parse "/system ntp client set enabled=yes servers=a.ntp.br,b.ntp.br"]; $f} on-error={:do {:local f [:parse "/system ntp client set enabled=yes primary-ntp=200.160.0.8 secondary-ntp=200.189.40.8"]; $f} on-error={}}
    :put "   >> CORRIGIDO: relogio ligado no NTP.br, fuso America/Sao_Paulo"
  } else={$vrP "ATENCAO" "Relogio sem NTP: as horas do log e dos avisos ficam erradas." "/system ntp client set enabled=yes servers=a.ntp.br,b.ntp.br  (RouterOS 6: primary-ntp=200.160.0.8)"}
} else={$ok "Relogio sincronizado pelo NTP"}

# ---------------------------------------------------------------- INTERNET E LINKS
:put ""
:put "--- 3. INTERNET E LINKS (ROTAS PADRAO) ---"
:local rec 0
:set rec [$pg "8.8.8.8" 5]
:if ($rec = 0) do={$vrP "GRAVE" "A RB esta SEM INTERNET agora (8.8.8.8 nao responde)." "Veja os links abaixo."} else={:if ($rec < 5) do={$vrP "ATENCAO" ("Internet com perda: " . $rec . " de 5 respostas.") "Perda constante e link ruim ou cabo/porta com erro (veja secao 4)."} else={$ok "Internet respondendo (5 de 5)"}}
:do {:local x [:resolve google.com]; $ok "DNS resolvendo nomes"} on-error={$vrP "GRAVE" "DNS nao resolve nomes (google.com)." "/ip dns set servers=8.8.8.8,1.1.1.1"}

:local rotas [:toarray ""]
:foreach r in=[/ip route find where dst-address=0.0.0.0/0 !disabled] do={
  :local tb "main"
  :do {:set tb [:tostr [/ip route get $r routing-table]]} on-error={}
  :do {:local rm [:tostr [/ip route get $r routing-mark]]; :if ([:len $rm] > 0) do={:set tb $rm}} on-error={}
  :if ($tb = "main" || [:len $tb] = 0) do={:set rotas ($rotas, $r)}
}
:local nr [:len $rotas]
:local semCheck 0
:local wans ""
:local gws ""
:local dists ""
:local dup 0
:local recursiva 0
:if ($nr = 0) do={$vrP "GRAVE" "Nao existe rota padrao (0.0.0.0/0): a RB nao sabe sair para a internet." "Confira o DHCP client / PPPoE da operadora ou crie a rota."}
:foreach r in=$rotas do={
  :local gw [:tostr [/ip route get $r gateway]]
  :local dist [/ip route get $r distance]
  :local ck ""
  :do {:set ck [:tostr [/ip route get $r check-gateway]]} on-error={}
  :local at "nao"
  :do {:if ([/ip route get $r active]) do={:set at "sim"}} on-error={}
  :local dyn "nao"
  :do {:if ([/ip route get $r dynamic]) do={:set dyn "sim"}} on-error={}
  :local com ""
  :do {:set com [:tostr [/ip route get $r comment]]} on-error={}
  :local ts ""
  :do {:set ts [:tostr [/ip route get $r target-scope]]} on-error={}
  # porta por onde sai
  :local st ""
  :do {:set st [:tostr [/ip route get $r immediate-gw]]} on-error={}
  :if ([:len $st] = 0) do={:do {:set st [:tostr [/ip route get $r gateway-status]]} on-error={}}
  :local wan ""
  :local p [:find $st "%"]
  :if ([:typeof $p] = "num") do={:set wan [:pick $st ($p + 1) [:len $st]]} else={
    :set p [:find $st "via "]
    :if ([:typeof $p] = "num") do={:set wan [:pick $st ($p + 4) [:len $st]]; :while ([:pick $wan 0 1] = " ") do={:set wan [:pick $wan 1 [:len $wan]]}}
  }
  :if ([:len $wan] = 0 && [:len [/interface find name=$gw]] > 0) do={:set wan $gw}
  :if ([:len $wan] = 0 && [:typeof [:toip $gw]] = "ip") do={:foreach a in=[/ip address find where !disabled] do={:do {
    :local ad [:tostr [/ip address get $a address]]
    :local px [[:parse (":return " . [:tostr [/ip address get $a network]] . [:pick $ad [:find $ad "/"] [:len $ad]])]]
    :if ([:toip $gw] in $px) do={:set wan [/ip address get $a interface]}
  } on-error={}}}
  :local ckd $ck
  :if ([:len $ckd] = 0) do={:set ckd "NENHUM"}
  :put ("   Link: gateway " . $gw . "  porta " . $wan . "  distancia " . $dist . "  em uso: " . $at . "  teste: " . $ckd . "  " . $com)
  :if ($ck != "ping" && $ck != "arp" && $ck != "bfd") do={:set semCheck ($semCheck + 1)}
  :if ([:typeof [:find ("," . $dists . ",") ("," . $dist . ",")]] = "num") do={:set dup ($dup + 1)}
  :set dists ($dists . "," . $dist)
  :if ([:len $wan] > 0 && [:typeof [:find ("," . $wans . ",") ("," . $wan . ",")]] != "num") do={:set wans ($wans . "," . $wan)}
  :if ([:tonum $ts] >= 11) do={:set recursiva ($recursiva + 1)}
  # o modem/gateway responde?
  :if ([:typeof [:toip $gw]] = "ip") do={
    :local g 0
    :set g [$pg $gw 3]
    :if ($recursiva = 0 || [:tonum $ts] < 11) do={:if ($g = 0) do={$vrP "GRAVE" ("O gateway " . $gw . " (porta " . $wan . ") nao responde: esse link esta caido ou o modem travou.") "Confira o modem/ONU desse link e o cabo da porta."} else={$ok ("Gateway " . $gw . " responde (" . $g . "/3)")}}
  }
  # PPPoE/DHCP com a mesma distancia
  :if ($dyn = "sim") do={:put "      (rota criada pelo DHCP client ou PPPoE: a distancia e definida la)"}
}
:set wans [:pick $wans 1 [:len $wans]]
:if ($nr >= 2) do={
  :if ($dup > 0) do={$vrP "GRAVE" "Duas rotas padrao com a MESMA distancia: a RB divide ou alterna o trafego sem controle e a troca de link falha." "De distancia 1 para o link principal e 2 para o reserva: /ip route set [find dst-address=0.0.0.0/0 gateway=GATEWAY_RESERVA] distance=2  (se vier do DHCP/PPPoE: default-route-distance=2 no cliente)"}
  :if ($semCheck > 0) do={
    :if ($fix) do={
      :foreach r in=[/ip route find where dst-address=0.0.0.0/0 !disabled !dynamic] do={:do {:local c [:tostr [/ip route get $r check-gateway]]; :if ($c != "ping" && $c != "bfd") do={/ip route set $r check-gateway=ping; :set semCheck ($semCheck - 1); :put ("   >> CORRIGIDO: check-gateway=ping na rota via " . [:tostr [/ip route get $r gateway]])}} on-error={}}
    }
    :if ($semCheck > 0) do={$vrP "GRAVE" ($semCheck . " rota(s) padrao SEM TESTE (check-gateway). E por isso que um link cai e o outro NAO ASSUME: a RB so troca se o cabo sair.") "Rota recursiva (testa a internet de verdade por cada link). Veja o modelo no fim do relatorio."}
    :if ($fix) do={$vrP "ATENCAO" "Liguei o teste simples (check-gateway=ping no modem). Ja ajuda, mas so percebe queda do modem: o certo e a rota recursiva." "Veja o modelo no fim do relatorio."}
  } else={
    :if ($recursiva = 0) do={$vrP "ATENCAO" "As rotas testam so o modem (check-gateway no gateway direto). Se a operadora cair depois do modem, a RB nao troca de link." "Use rota recursiva: modelo no fim do relatorio."} else={$ok "Troca automatica de link com rota recursiva"}
  }
} else={:if ($nr = 1) do={:put "   [info] So 1 link de internet configurado (sem reserva)."}}
:put ("   Portas de internet encontradas: " . $wans)

# PPPoE e DHCP client das operadoras
:do {:foreach i in=[/interface pppoe-client find where !disabled] do={
  :local nm [/interface pppoe-client get $i name]
  :if ([/interface get [find name=$nm] running]) do={$ok ("PPPoE " . $nm . " conectado")} else={$vrP "GRAVE" ("PPPoE " . $nm . " NAO conecta.") ("Confira usuario/senha e o modem em bridge: /log print where topics~\"pppoe\"")}
  :local adr [:tostr [/interface pppoe-client get $i add-default-route]]
  :if ($adr != "true" && $adr != "yes") do={:put ("   [info] PPPoE " . $nm . " nao cria rota padrao (add-default-route=no)")}
}} on-error={}
:do {:foreach i in=[/ip dhcp-client find where !disabled] do={
  :local nm [:tostr [/ip dhcp-client get $i interface]]
  :local s [:tostr [/ip dhcp-client get $i status]]
  :if ($s = "bound") do={$ok ("DHCP client na " . $nm . " pegou IP")} else={$vrP "GRAVE" ("DHCP client na " . $nm . " sem IP (status: " . $s . ").") "Modem/ONU desse link desligado, travado ou cabo ruim."}
}} on-error={}

# ---------------------------------------------------------------- NAT
:put ""
:put "--- 4. NAT (sem NAT no link reserva, a internet nao volta quando ele assume) ---"
:local natGeral 0
:foreach n in=[/ip firewall nat find where chain=srcnat action~"masquerade|src-nat" !disabled] do={:if ([:len [:tostr [/ip firewall nat get $n out-interface]]] = 0 && [:len [:tostr [/ip firewall nat get $n out-interface-list]]] = 0) do={:set natGeral ($natGeral + 1)}}
:local temMasq [:len [/ip firewall nat find where chain=srcnat action~"masquerade|src-nat" !disabled]]
:if ($temMasq = 0) do={$vrP "ATENCAO" "Nenhuma regra de NAT (masquerade/src-nat). Se a rede interna usa IP privado, nada navega." "/ip firewall nat add chain=srcnat out-interface=PORTA_DA_INTERNET action=masquerade"}
:if ($natGeral > 0) do={$ok "Masquerade sem porta definida (vale para todos os links)"} else={
  :foreach w in=[:toarray $wans] do={
    :local tem [:len [/ip firewall nat find where chain=srcnat action~"masquerade|src-nat" !disabled out-interface=$w]]
    :foreach n in=[/ip firewall nat find where chain=srcnat action~"masquerade|src-nat" !disabled] do={
      :local ls [:tostr [/ip firewall nat get $n out-interface-list]]
      :if ([:len $ls] > 0) do={:if ([:len [/interface list member find where list=$ls interface=$w]] > 0) do={:set tem ($tem + 1)}}
    }
    :if ($tem > 0) do={$ok ("NAT na porta " . $w)} else={
      :if ($fix && $temMasq > 0) do={/ip firewall nat add chain=srcnat out-interface=$w action=masquerade comment="varredura: NAT do link"; :put ("   >> CORRIGIDO: masquerade criado para " . $w)} else={
      $vrP "GRAVE" ("Sem NAT na porta " . $w . ": quando esse link assume, os clientes ficam sem internet.") ("/ip firewall nat add chain=srcnat out-interface=" . $w . " action=masquerade")}
    }
  }
}

# ---------------------------------------------------------------- PORTAS E CABOS
:put ""
:put "--- 5. PORTAS E CABOS ---"
:foreach i in=[/interface find where type="ether" !disabled] do={
  :local nm [/interface get $i name]
  :local q 0
  :do {:set q [/interface get $i link-downs]} on-error={}
  :local re 0
  :do {:set re ([/interface get $i rx-error] + [/interface get $i tx-error])} on-error={}
  :local run [/interface get $i running]
  :local ehWan ([:typeof [:find ("," . $wans . ",") ("," . $nm . ",")]] = "num")
  :if ($ehWan && !$run) do={$vrP "GRAVE" ("Porta de internet " . $nm . " SEM CABO/LINK.") "Cabo, conector ou modem desligado."}
  :if ($q >= 10) do={$vrP "ATENCAO" ("Porta " . $nm . " caiu " . $q . " vezes desde que a RB ligou (cabo ou conector ruim, ou o aparelho do outro lado reiniciando).") "Troque o cabo/conector. Contador: /interface print stats"}
  :if ($re >= 1000) do={$vrP "ATENCAO" ("Porta " . $nm . " com " . $re . " erros de pacote (cabo ruim, interferencia ou velocidade/duplex errados).") ("Troque o cabo ou fixe a velocidade: /interface ethernet monitor " . $nm . " once")}
}
:foreach i in=[/interface ethernet find where name~"sfp"] do={:do {
  :local nm [/interface ethernet get $i name]
  :local f [:parse (":local r \"\"; /interface ethernet monitor [find name=\"" . $nm . "\"] once do={:set r \$\"sfp-rx-power\"}; :return \$r")]
  :local v [:tostr [$f]]
  :if ([:len $v] > 0) do={
    :local n [:tonum [:pick $v 0 [:find $v "."]]]
    :if ([:typeof $n] = "num" && $n <= -25) do={$vrP "GRAVE" ("Sinal da fibra fraco na " . $nm . ": " . $v . " dBm.") "Limpe o conector, troque o cordao/SFP ou chame a operadora (bom: -8 a -24 dBm)."} else={$ok ("Fibra " . $nm . ": " . $v . " dBm")}
  }
} on-error={}}

# ---------------------------------------------------------------- TUNEIS
:put ""
:put "--- 6. TUNEIS (GRE / EoIP / IPIP) ---"
:foreach tp in={"gre";"eoip";"ipip"} do={:do {
  :local f [:parse (":local o \"\"; :foreach t in=[/interface " . $tp . " find !disabled] do={:set o (\$o . [/interface " . $tp . " get \$t name] . \"|\" . [:tostr [/interface " . $tp . " get \$t keepalive]] . \";\")}; :return \$o")]
  :local lst [$f]
  :while ([:len $lst] > 0) do={
    :local e [:pick $lst 0 [:find $lst ";"]]
    :set lst [:pick $lst ([:find $lst ";"] + 1) [:len $lst]]
    :local nm [:pick $e 0 [:find $e "|"]]
    :local ka [:pick $e ([:find $e "|"] + 1) [:len $e]]
    :if ([:len $ka] = 0 || $ka = "none") do={
      :if ($fix) do={:local g [:parse ("/interface " . $tp . " set [find name=\"" . $nm . "\"] keepalive=10s,10")]; $g; :put ("   >> CORRIGIDO: keepalive no tunel " . $nm)} else={
      $vrP "ATENCAO" ("Tunel " . $nm . " sem keepalive: ele parece ligado mesmo caido, e ninguem fica sabendo.") ("/interface " . $tp . " set [find name=\"" . $nm . "\"] keepalive=10s,10")}
    }
    :if (![/interface get [find name=$nm] running]) do={$vrP "GRAVE" ("Tunel " . $nm . " CAIDO agora.") ("Confira se o outro lado esta no ar e o IP remoto. Para religar: /interface disable " . $nm . "; /interface enable " . $nm)} else={$ok ("Tunel " . $nm . " funcionando")}
  }
} on-error={}}

# ---------------------------------------------------------------- DHCP
:put ""
:put "--- 7. DHCP DA REDE INTERNA ---"
:foreach p in=[/ip pool find] do={:do {
  :local pn [/ip pool get $p name]
  :local tam 0
  :foreach fx in=[:toarray [/ip pool get $p ranges]] do={
    :local s [:tostr $fx]
    :local h [:find $s "-"]
    :if ([:typeof $h] = "num") do={:set tam ($tam + ([:toip [:pick $s ($h + 1) [:len $s]]] - [:toip [:pick $s 0 $h]]) + 1)} else={
      :local b [:find $s "/"]
      :if ([:typeof $b] = "num") do={:local m [:tonum [:pick $s ($b + 1) [:len $s]]]; :local z 1; :for k from=1 to=(32 - $m) do={:set z ($z * 2)}; :set tam ($tam + $z - 2)} else={:set tam ($tam + 1)}
    }
  }
  :local us [:len [/ip pool used find pool=$pn]]
  :if ($tam > 0) do={
    :local pc ($us * 100 / $tam)
    :if ($pc >= 90) do={$vrP "GRAVE" ("Faixa de IP " . $pn . " quase cheia: " . $us . " de " . $tam . ". Aparelho novo fica sem IP.") "Aumente a faixa em /ip pool ou baixe o lease-time do DHCP."} else={$ok ("Faixa " . $pn . ": " . $us . " de " . $tam . " IPs usados")}
  }
} on-error={}}
:local conf [:len [/log find where message~"conflict"]]
:if ($conf > 0) do={$vrP "ATENCAO" ("O log tem " . $conf . " aviso(s) de CONFLITO DE IP.") ("/log print where message~\"conflict\"  (dois aparelhos com o mesmo IP fixo)")}
:local loop [:len [/log find where message~"loop"]]
:if ($loop > 0) do={$vrP "GRAVE" ("O log tem " . $loop . " aviso(s) de LOOP de rede (cabo ligando o switch nele mesmo). Isso derruba a rede inteira.") ("/log print where message~\"loop\"  e procure o cabo dobrado no switch daquela porta.")}

# ---------------------------------------------------------------- LOG
:put ""
:put "--- 8. ERROS NO LOG DA RB ---"
:local lg [/log find where topics~"critical|error"]
:local nl [:len $lg]
:if ($nl = 0) do={$ok "Nenhum erro no log"} else={
  $vrP "ATENCAO" ($nl . " erro(s) no log. Os ultimos estao logo abaixo.") "/log print where topics~error   e   /log print where topics~critical"
  :local i0 0
  :if ($nl > 8) do={:set i0 ($nl - 8)}
  :for i from=$i0 to=($nl - 1) do={:do {:local x [:pick $lg $i]; :put ("      " . [/log get $x time] . "  " . [/log get $x message])} on-error={}}
}
:local caiu [:len [/log find where message~"link down"]]
:if ($caiu >= 20) do={$vrP "ATENCAO" ("O log tem " . $caiu . " quedas de porta (link down).") ("/log print where message~\"link down\"  mostra qual porta cai mais.")}
:if ($fix) do={:do {/system logging action set [find name="memory"] memory-lines=2000; :put "   >> CORRIGIDO: log guarda 2000 linhas"} on-error={}}

# ---------------------------------------------------------------- SEGURANCA
:put ""
:put "--- 9. SEGURANCA ---"
:foreach s in={"telnet";"ftp";"www"} do={:do {
  :if (![/ip service get [find name=$s] disabled]) do={$vrP "ATENCAO" ("Servico " . $s . " ligado (senha vai sem criptografia).") ("/ip service disable " . $s . "  (use Winbox/SSH)")}
} on-error={}}
:if ([:len [/user find name="admin"]] > 0) do={$vrP "ATENCAO" "Usuario admin existe: e o primeiro que os robos tentam." "Crie um usuario seu (grupo full), entre com ele e desative o admin: /user disable admin"}
:local drop [:len [/ip firewall filter find where chain=input action~"drop|reject" !disabled]]
:if ($drop = 0) do={$vrP "GRAVE" "Nenhuma regra bloqueando acesso a RB (chain=input). Qualquer um na internet tenta entrar no Winbox/SSH." "Libere so a sua rede/VPN e bloqueie o resto na porta de internet. Peca o modelo pronto."} else={$ok "Firewall de entrada tem bloqueio"}
:do {:if ([/ip dns get allow-remote-requests] && $drop = 0) do={$vrP "GRAVE" "DNS aberto para a internet (usado em ataques e deixa a RB lenta)." "Bloqueie a porta 53 vinda da internet no firewall (chain=input)."}} on-error={}
:local senha [:len [/log find where message~"login failure"]]
:if ($senha >= 10) do={$vrP "ATENCAO" ($senha . " tentativas de senha errada no log: alguem tentando invadir.") ("/log print where message~\"login failure\"  e bloqueie o IP / restrinja o acesso.")}

# ---------------------------------------------------------------- MONITOR
:put ""
:put "--- 10. MONITOR DAS RBs ---"
:local mon ""
:foreach n in={"monitor-rb";"monitor-vivo";"monitor-log";"monitor-backup"} do={:if ([:len [/system scheduler find where name=$n !disabled]] = 0) do={:set mon ($mon . " " . $n)}}
:if ([:len $mon] > 0) do={$vrP "ATENCAO" ("Partes do Monitor que nao estao rodando nesta RB:" . $mon) "Cole de novo o codigo de Adicionar RB do painel."} else={$ok "Monitor instalado"}

# ---------------------------------------------------------------- RESUMO
:put ""
:put "================ RESULTADO ================"
:if ($vrN = 0) do={:put "Nenhum problema encontrado."} else={:put ($vrN . " ponto(s) para resolver:"); :put $vrL}
:if ($nr >= 2 && $recursiva = 0) do={
  :put ""
  :put "--- MODELO: troca automatica de link que testa a internet de verdade ---"
  :put "Troque GW1/GW2 pelos gateways dos seus links (os mostrados na secao 3)."
  :put "Apague antes as rotas padrao antigas. Faca com acesso fisico ou pela VPN."
  :put "/ip route add dst-address=208.67.222.222/32 gateway=GW1 scope=10 comment=\"teste LINK1\""
  :put "/ip route add dst-address=9.9.9.9/32 gateway=GW2 scope=10 comment=\"teste LINK2\""
  :put "/ip route add dst-address=0.0.0.0/0 gateway=208.67.222.222 distance=1 check-gateway=ping target-scope=11 comment=\"LINK1: nome\""
  :put "/ip route add dst-address=0.0.0.0/0 gateway=9.9.9.9 distance=2 check-gateway=ping target-scope=11 comment=\"LINK2: nome\""
  :put "Se o link for PPPoE, use o nome da interface (ex.: pppoe-out1) no lugar de GW."
}
:if (!$fix) do={:put ""; :put "Nada foi alterado. Para corrigir o que e seguro, rode de novo com corrigir \"sim\"."}
:put "=========================================="
/system script environment remove [find name~"^vr[NLP]\$"]
}
