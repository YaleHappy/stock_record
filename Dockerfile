FROM php:8.4-apache

RUN apt-get update \
    && apt-get install -y --no-install-recommends libonig-dev \
    && docker-php-ext-install pdo_mysql mbstring \
    && a2dismod -f mpm_event mpm_worker \
    && a2enmod mpm_prefork \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /var/www/html
COPY index.php api.php config.php database.php ./
COPY assets/ ./assets/
COPY docker/apache-portfolio.conf /etc/apache2/conf-enabled/portfolio.conf
COPY docker/php-production.ini /usr/local/etc/php/conf.d/portfolio.ini
COPY docker/start-railway.sh /usr/local/bin/start-railway.sh
RUN sed -i 's/\r$//' /usr/local/bin/start-railway.sh

EXPOSE 8080
CMD ["sh", "/usr/local/bin/start-railway.sh"]
